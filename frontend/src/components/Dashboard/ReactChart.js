import React from 'react';
import { format } from 'date-fns';
import Paper from '@mui/material/Paper';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

const ReactChart = ({ paymentHistory = [] }) => {
  const data = paymentHistory.map((payment) => ({
    date: payment.datePaid ? format(new Date(payment.datePaid), 'MMM do yy') : '',
    amount: payment.amountPaid,
  }));

  return (
    <Paper sx={{ p: 2 }}>
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="date" />
          <YAxis />
          <Tooltip />
          <Bar dataKey="amount" fill="#1976D2" />
        </BarChart>
      </ResponsiveContainer>
    </Paper>
  );
};

export default ReactChart;
