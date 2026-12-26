import crypto from 'crypto';
import cron from 'node-cron';
import nodemailer from 'nodemailer';
import InvoiceModel from '../models/InvoiceModel.js';
import ProfileModel from '../models/ProfileModel.js';
import reminderEmail from '../documents/reminderEmail.js';

const getTransporter = () =>
  nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

export const sendReminderForInvoice = async (invoice) => {
  const totalAmountReceived = (invoice.paymentRecords || []).reduce(
    (sum, rec) => sum + Number(rec.amountPaid || 0),
    0
  );
  const balanceDue = Number(invoice.total || 0) - totalAmountReceived;

  if (balanceDue <= 0) {
    throw new Error('Invoice is already paid');
  }
  if (!invoice.client?.email) {
    throw new Error('Client email is missing');
  }

  if (!invoice.shareToken) {
    invoice.shareToken = crypto.randomBytes(32).toString('hex');
  }

  const creatorId = invoice.creator?.[0];
  const company = creatorId ? await ProfileModel.findOne({ userId: creatorId }) : null;

  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
  const link = `${frontendUrl}/invoice/${invoice._id}?token=${invoice.shareToken}`;

  const msPerDay = 1000 * 60 * 60 * 24;
  const daysOverdue = invoice.dueDate
    ? Math.max(0, Math.floor((Date.now() - new Date(invoice.dueDate).getTime()) / msPerDay))
    : 0;

  const formattedBalance = `${invoice.currency ? `${invoice.currency} ` : ''}${balanceDue.toLocaleString('en-US')}`;
  const companyName = company?.businessName || company?.name || 'FinDesk';

  const html = reminderEmail({
    dueDate: invoice.dueDate,
    balanceDue: formattedBalance,
    company: company || {},
    link,
    id: invoice.invoiceNumber,
    daysOverdue,
  });

  const transporter = getTransporter();
  await transporter.sendMail({
    from: 'FinDesk <hello@findesk.com>',
    to: invoice.client.email,
    replyTo: company?.email || undefined,
    subject: `Payment Reminder: Invoice #${invoice.invoiceNumber} from ${companyName}`,
    text: `Reminder: Invoice #${invoice.invoiceNumber} from ${companyName} has a balance due of ${formattedBalance}. View invoice: ${link}`,
    html,
  });

  invoice.lastReminderSent = new Date();
  invoice.reminderCount = (invoice.reminderCount || 0) + 1;
  await invoice.save();

  return {
    lastReminderSent: invoice.lastReminderSent,
    reminderCount: invoice.reminderCount,
  };
};

export const startOverdueReminderJob = () => {
  cron.schedule(
    '0 9 * * *',
    async () => {
      const threeDaysAgo = new Date(Date.now() - 72 * 60 * 60 * 1000);
      try {
        const overdueInvoices = await InvoiceModel.find({
          status: { $ne: 'Paid' },
          autoReminders: { $ne: false },
          dueDate: { $lt: new Date() },
          'client.email': { $exists: true, $ne: '' },
          $or: [
            { lastReminderSent: { $exists: false } },
            { lastReminderSent: null },
            { lastReminderSent: { $lt: threeDaysAgo } },
          ],
        });

        for (const invoice of overdueInvoices) {
          try {
            await sendReminderForInvoice(invoice);
          } catch (err) {
            console.error(`Failed to send reminder for invoice ${invoice._id}:`, err.message);
          }
        }
      } catch (err) {
        console.error('Overdue reminder job error:', err.message);
      }
    },
    { timezone: 'Asia/Kolkata' }
  );

  console.log('Overdue reminder cron job scheduled (daily 09:00 IST)');
};
