import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import puppeteer from 'puppeteer';
import QRCode from 'qrcode';
import { rateLimit } from 'express-rate-limit';

import auth from './middleware/auth.js';
import InvoiceModel from './models/InvoiceModel.js';
import ProfileModel from './models/ProfileModel.js';
import invoiceRoutes from './routes/invoices.js';
import clientRoutes from './routes/clients.js';
import userRoutes from './routes/userRoutes.js';
import profileRoutes from './routes/profile.js';
import pdfTemplate from './documents/index.js';
import emailTemplate from './documents/email.js';
import { startOverdueReminderJob } from './jobs/overdueReminders.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const logoPath = path.join(__dirname, 'assets', 'logo.png');
const logoDataUri = fs.existsSync(logoPath)
  ? `data:image/png;base64,${fs.readFileSync(logoPath).toString('base64')}`
  : '';

const app = express();

app.use(express.json({ limit: '30mb', extended: true }));
app.use(express.urlencoded({ limit: '30mb', extended: true }));
const allowedOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:5173',
  'http://localhost:5173',
  'http://localhost:3000',
];

app.use(
  cors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use('/invoices', invoiceRoutes);
app.use('/clients', clientRoutes);
app.use('/users', userRoutes);
app.use('/profiles', profileRoutes);

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT) || 587,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const emailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many email requests, please try again later.' },
});

const findBrowserExecutable = () => {
  if (process.env.PUPPETEER_EXECUTABLE_PATH && fs.existsSync(process.env.PUPPETEER_EXECUTABLE_PATH)) {
    return process.env.PUPPETEER_EXECUTABLE_PATH;
  }
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return candidates.find((p) => fs.existsSync(p));
};

const generatePdfBuffer = async (html) => {
  const executablePath = findBrowserExecutable();
  const browser = await puppeteer.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    return await page.pdf({ format: 'A4', printBackground: true });
  } finally {
    await browser.close();
  }
};

const buildUpiLink = (upiId, payeeName, amount, invoiceNumber) => {
  if (!upiId || !upiId.trim() || Number(amount) <= 0) return '';
  return `upi://pay?pa=${encodeURIComponent(upiId.trim())}&pn=${encodeURIComponent(payeeName || 'FinDesk')}&am=${Number(amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent('Invoice ' + (invoiceNumber || ''))}`;
};

const formatNumber = (val) =>
  Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

const buildInvoicePayload = (invoice, company, link = '') => {
  const totalAmountReceived = (invoice.paymentRecords || []).reduce(
    (sum, rec) => sum + Number(rec.amountPaid || 0),
    0
  );
  const balanceDue = Number(invoice.total || 0) - totalAmountReceived;

  return {
    name: invoice.client?.name || '',
    address: invoice.client?.address || '',
    phone: invoice.client?.phone || '',
    email: invoice.client?.email || '',
    dueDate: invoice.dueDate,
    date: invoice.createdAt,
    id: invoice.invoiceNumber,
    notes: invoice.notes || '',
    subTotal: formatNumber(invoice.subTotal),
    total: formatNumber(invoice.total),
    type: invoice.type || 'Invoice',
    currency: invoice.currency || '',
    vat: formatNumber(invoice.vat),
    items: invoice.items || [],
    status: invoice.status || 'Unpaid',
    totalAmountReceived: formatNumber(totalAmountReceived),
    balanceDue: formatNumber(balanceDue),
    balanceDueRaw: balanceDue,
    company: {
      ...(company?.toObject ? company.toObject() : company || {}),
      logo: company?.logo || logoDataUri,
    },
    link,
  };
};

// SEND PDF INVOICE VIA EMAIL (authenticated, rate-limited, DB-backed)
app.post('/send-pdf', auth, emailLimiter, async (req, res) => {
  const invoiceId = req.body?.invoiceId || req.body?.id;
  if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
    return res.status(400).json({ message: 'Valid invoiceId is required' });
  }

  try {
    const invoice = await InvoiceModel.findById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    if (!invoice.creator?.includes(req.userId)) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    if (!invoice.client?.email) {
      return res.status(400).json({ message: 'Client email is missing' });
    }

    if (!invoice.shareToken) {
      invoice.shareToken = crypto.randomBytes(32).toString('hex');
      await invoice.save();
    }

    const company = await ProfileModel.findOne({ userId: req.userId });
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const link = `${frontendUrl}/invoice/${invoice._id}?token=${invoice.shareToken}`;
    const payload = buildInvoicePayload(invoice, company, link);

    let upiQrCode = '';
    if (payload.balanceDueRaw > 0 && company?.upiId) {
      const upiLink = buildUpiLink(
        company.upiId,
        company.businessName || company.name,
        payload.balanceDueRaw,
        invoice.invoiceNumber
      );
      if (upiLink) {
        upiQrCode = await QRCode.toDataURL(upiLink, { width: 150, margin: 1 });
      }
    }

    const pdfBuffer = await generatePdfBuffer(
      pdfTemplate({ ...payload, upiQrCode, upiId: company?.upiId || '' })
    );

    await transporter.sendMail({
      from: 'FinDesk <hello@findesk.com>',
      to: invoice.client.email,
      replyTo: company?.email || undefined,
      subject: `Invoice from ${company?.businessName || company?.name || 'FinDesk'}`,
      text: `Invoice from ${company?.businessName || company?.name || 'FinDesk'}`,
      html: emailTemplate(payload),
      attachments: [
        {
          filename: 'invoice.pdf',
          content: pdfBuffer,
        },
      ],
    });

    return res.sendStatus(200);
  } catch (error) {
    console.error('send-pdf error:', error);
    return res.status(500).json({ message: 'Failed to send invoice PDF' });
  }
});

// CREATE AND RETURN PDF INVOICE IN MEMORY (authenticated, DB-backed)
app.post('/create-pdf', auth, async (req, res) => {
  const invoiceId = req.body?.invoiceId || req.body?.id;
  if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
    return res.status(400).json({ message: 'Valid invoiceId is required' });
  }

  try {
    const invoice = await InvoiceModel.findById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    if (!invoice.creator?.includes(req.userId)) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    const company = await ProfileModel.findOne({ userId: req.userId });
    const payload = buildInvoicePayload(invoice, company);

    let upiQrCode = '';
    if (payload.balanceDueRaw > 0 && company?.upiId) {
      const upiLink = buildUpiLink(
        company.upiId,
        company.businessName || company.name,
        payload.balanceDueRaw,
        invoice.invoiceNumber
      );
      if (upiLink) {
        upiQrCode = await QRCode.toDataURL(upiLink, { width: 150, margin: 1 });
      }
    }

    const pdfBuffer = await generatePdfBuffer(
      pdfTemplate({ ...payload, upiQrCode, upiId: company?.upiId || '' })
    );

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="invoice.pdf"',
    });
    return res.send(pdfBuffer);
  } catch (error) {
    console.error('create-pdf error:', error);
    return res.status(500).json({ message: 'Failed to generate invoice PDF' });
  }
});

app.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Service is healthy',
    data: {
      status: 'ok',
      environment: process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString(),
    },
  });
});

app.get('/', (req, res) => {
  res.send('SERVER IS RUNNING');
});

const DB_URL = process.env.DB_URL;
const PORT = process.env.PORT || 5000;

mongoose
  .connect(DB_URL)
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port: ${PORT}`));
    startOverdueReminderJob();
  })
  .catch((error) => console.log(error.message));
