import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import BarChart from '../components/admin/BarChart';

const day = (n, value, detail = '1 order') => ({ label: `${n} Dec`, value, detail });

describe('BarChart', () => {
  it('says so when there is nothing to draw', () => {
    const { rerender } = render(<BarChart data={[]} label="Revenue per day" />);
    expect(screen.getByText('No sales in this period.')).toBeInTheDocument();

    rerender(<BarChart data={[day(1, 0), day(2, 0)]} label="Revenue per day" />);
    expect(screen.getByText('No sales in this period.')).toBeInTheDocument();
  });

  it('draws a bar only for days with sales, with a readable tooltip', () => {
    const { container } = render(<BarChart data={[day(1, 10000), day(2, 0, '0 orders'), day(3, 20000, '2 orders')]} label="Revenue per day" />);

    const bars = container.querySelectorAll('rect.bar');
    expect(bars).toHaveLength(2);
    expect(bars[0].querySelector('title').textContent).toBe('1 Dec: ₹100, 1 order');
  });

  it('uses round axis labels', () => {
    const { container } = render(<BarChart data={[day(1, 20000)]} label="Revenue per day" />);
    const labels = Array.from(container.querySelectorAll('text.y-label')).map((n) => n.textContent);
    expect(labels).toEqual(['₹0', '₹50', '₹100', '₹150', '₹200']);
  });

  it('thins the date labels so they never overlap', () => {
    const many = Array.from({ length: 30 }, (_, i) => day(i + 1, 1000));
    const { container, rerender } = render(<BarChart data={many} label="x" />);
    expect(container.querySelectorAll('text.x-label')).toHaveLength(8);

    rerender(<BarChart data={many.slice(0, 8)} label="x" />);
    expect(container.querySelectorAll('text.x-label')).toHaveLength(8);
  });

  it('hides the drawing from screen readers and offers the same numbers as a table', () => {
    const { container } = render(<BarChart data={[day(5, 50000), day(6, 0, '0 orders')]} label="Revenue per day" />);

    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');

    const table = screen.getByRole('table', { name: 'Revenue per day' });
    expect(within(table).getByRole('rowheader', { name: '5 Dec' })).toBeInTheDocument();
    expect(within(table).getByRole('cell', { name: '₹500' })).toBeInTheDocument();
    expect(within(table).getByRole('cell', { name: '0 orders' })).toBeInTheDocument();
  });
});