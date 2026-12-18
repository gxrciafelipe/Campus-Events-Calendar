import { fireEvent, render, screen } from '@testing-library/react';
import { SelectField } from './SelectField';

describe('SelectField', () => {
  it('shows a visible label tied to the select, with its options', () => {
    render(
      <SelectField label="Status" defaultValue="b">
        <option value="a">Draft</option>
        <option value="b">Published</option>
      </SelectField>,
    );
    const select = screen.getByLabelText('Status');
    expect(select).toHaveValue('b');
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('is valid and has no description without an error', () => {
    render(<SelectField label="Status" />);
    const select = screen.getByLabelText('Status');
    expect(select).not.toHaveAttribute('aria-describedby');
    expect(select).not.toHaveAttribute('aria-invalid');
  });

  it('links the error text to the select with aria-describedby', () => {
    render(<SelectField label="Status" error="Choose a status." />);
    const select = screen.getByLabelText('Status');
    expect(select).toBeInvalid();
    expect(select).toHaveAccessibleDescription('Choose a status.');
  });

  it('reports a change and can be disabled', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <SelectField label="Status" onChange={onChange}>
        <option value="a">Draft</option>
        <option value="b">Published</option>
      </SelectField>,
    );
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'b' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    rerender(<SelectField label="Status" disabled />);
    expect(screen.getByLabelText('Status')).toBeDisabled();
  });
});
