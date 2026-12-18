import { describe, expect, it } from 'vitest';
import { validateReportReason } from './reportReason';

describe('validateReportReason', () => {
  it.each([
    ['', "Say what's wrong with this event."],
    ['   \n  ', "Say what's wrong with this event."],
    ['Too short', 'Use at least 10 characters.'],
    ['  123456789  ', 'Use at least 10 characters.'],
    // Five astral characters (like emoji) are ten UTF-16 units but five characters to the database.
    ['𝒜𝒜𝒜𝒜𝒜', 'Use at least 10 characters.'],
    ['x'.repeat(501), 'Use 500 characters or fewer.'],
  ])('refuses %j with "%s"', (input, error) => {
    expect(validateReportReason(input)).toEqual({ ok: false, error });
  });

  it.each([
    ['1234567890', '1234567890'],
    ['x'.repeat(500), 'x'.repeat(500)],
    // 250 of them are 500 UTF-16 units and 250 characters.
    ['𝒜'.repeat(250), '𝒜'.repeat(250)],
    ['  The room is wrong.\n', 'The room is wrong.'],
    ['Line one.\nLine two.', 'Line one.\nLine two.'],
  ])('accepts %j as %j', (input, value) => {
    expect(validateReportReason(input)).toEqual({ ok: true, value });
  });
});
