import moment from 'moment';
import { escapeHtml, sanitizeUrl } from '../utils/escapeHtml.js';

export default function ({ dueDate, type, balanceDue, company = {}, link, id }) {
  const safeLogo = sanitizeUrl(company?.logo);
  const safeLink = sanitizeUrl(link, '#');
  const companyName = escapeHtml(company?.businessName || company?.name || '');

  return `
<!DOCTYPE html>
<html>
<head>
<style>
html, body { margin: 0 auto; padding: 0; }
.layout {
    background-color: #EEEEEE;
    font-family: "Roboto";
    width: 100%;
    color: #484b5b;
    padding: 20px 0;
}
.content {
    text-align: center;
    background-color: white;
    width: 75%;
    margin: 0 auto;
    padding: 25px;
}
.name { line-height: 20px; font-size: 24px; }
.logo { width: 150px; margin: 0px auto; }
hr {
  border: 0;
  clear: both;
  display: block;
  width: 96%;
  background-color: #d1d1d1;
  height: 1px;
  margin-top: 20px;
}
.link-container { padding: 25px; margin: 0 auto; }
.invoice-link {
    padding: 18px 30px;
    background-color: #1a64db;
    width: 50%;
    margin: 0 auto;
    border-radius: 50px;
    border: none;
    color: white;
    font-size: 18px;
    text-decoration: none;
}
.address { text-align: center; }
.address p { line-height: 7px; font-size: 15px; }
.address h2 { font-size: 17px; }
.footer {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
}
.footer-logo { width: 50px; margin: 20px auto; display: block; }
@media only screen and (max-width: 600px) {
  .content { width: 100%; }
  .invoice-link { width: 100%; }
}
</style>
</head>
<body>
  <div class="layout">
    <div class="content">
      ${safeLogo ? `<img src="${escapeHtml(safeLogo)}" class="logo" />` : ''}
      <h1 class="name">${companyName}</h1>
      <hr>
      <div>
        <p style="font-size: 18px">${
          Number(balanceDue) <= 0 ? 'Thank you for your business' : escapeHtml(type)
        } ${Number(balanceDue) !== 0 ? 'for' : ''} <span style="font-weight: 700">${
          Number(balanceDue) <= 0 ? '' : escapeHtml(balanceDue)
        }</span> ${Number(balanceDue) <= 0 ? '' : 'due by'} <span style="font-weight: 700">${
          Number(balanceDue) <= 0 ? '' : escapeHtml(moment(dueDate).format('MMM Do YYYY'))
        }</span></p>
      </div>

      <div class="link-container">
        <a href="${escapeHtml(safeLink)}" class="invoice-link" style="color: white">
          ${Number(balanceDue) <= 0 ? 'View Receipt' : `View ${escapeHtml(type)}`}
        </a>
      </div>

      <p style="font-size: 14px; padding: 20px">#${escapeHtml(id)}</p>

      <div class="address">
        <h2>${escapeHtml(company?.businessName)}</h2>
        <p>${escapeHtml(company?.phoneNumber)}</p>
        <p>${escapeHtml(company?.website)}</p>
      </div>
    </div>

    <div class="footer">
      <a href="#">
        <img class="footer-logo" src="https://i.postimg.cc/hGZKzdkS/logo.png" alt="FinDesk"/>
      </a>
    </div>
    <p style="text-align: center">Make beautiful invoices for free with FinDesk</p>
  </div>
</body>
</html>`;
}
