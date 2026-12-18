import { fireEvent, render, screen } from '@testing-library/react';
import { TextAreaField } from './TextAreaField';

describe('TextAreaField', () => {
  it('shows a visible label tied to the text area', () => {
    render(<TextAreaField label="Description" />);
    expect(screen.getByRole('textbox', { name: 'Description' })).toBeInTheDocument();
  });

  it('is valid and has no description without an error', () => {
    render(<TextAreaField label="Description" />);
    const area = screen.getByLabelText('Description');
    expect(area).not.toHaveAttribute('aria-describedby');
    expect(area).not.toHaveAttribute('aria-invalid');
  });

  it('links the error text to the text area with aria-describedby', () => {
    render(<TextAreaField label="Description" error="Use 4,000 characters or fewer." />);
    const area = screen.getByLabelText('Description');
    expect(area).toBeInvalid();
    expect(area).toHaveAccessibleDescription('Use 4,000 characters or fewer.');
  });

  it('accepts typing across lines', () => {
    const onChange = vi.fn();
    render(<TextAreaField label="Description" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'One\nTwo' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Description')).toHaveValue('One\nTwo');
  });
});
