import React from 'react';
import { format } from 'date-fns';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

function Chart({ paymentHistory = [] }) {
  const data = paymentHistory
    .map((item) => {
      const dateObj = new Date(item?.datePaid);
      if (!item?.datePaid || Number.isNaN(dateObj.getTime())) return null;
      return {
        date: format(dateObj, 'dd/MM/yy'),
        amount: Number(item.amountPaid || 0),
      };
    })
    .filter(Boolean);

  return (
    <div className="w-[94%] md:w-[90%] mx-auto my-3 bg-white p-4 rounded">
      <ResponsiveContainer width="100%" height={300}>
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="date" />
          <YAxis />
          <Tooltip />
          <Bar dataKey="amount" name="Payment Received" fill="#1976d2" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default Chart;
