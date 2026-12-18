import { describe, expect, it } from 'vitest';
import { COLOR_SWATCHES, validateOrganization } from './organizationSchema';

const VALID = { name: 'Resident Council', label: 'RC event', color_key: 'teal' };

describe('validateOrganization', () => {
  it('accepts valid values and trims the name and label', () => {
    expect(
      validateOrganization({ ...VALID, name: '  Resident Council ', label: ' RC event  ' }),
    ).toEqual({
      ok: true,
      value: VALID,
    });
  });

  it.each(COLOR_SWATCHES.map((swatch) => swatch.key))('accepts the color key %s', (key) => {
    expect(validateOrganization({ ...VALID, color_key: key }).ok).toBe(true);
  });

  it.each([
    ['name', { name: '' }, 'Use at least 2 characters.'],
    ['name', { name: ' a ' }, 'Use at least 2 characters.'],
    ['name', { name: 'x'.repeat(81) }, 'Use 80 characters or fewer.'],
    ['name', { name: 'Two\nlines' }, 'Remove line breaks and tabs.'],
    ['label', { label: '' }, 'Use at least 2 characters.'],
    ['label', { label: 'x'.repeat(25) }, 'Use 24 characters or fewer.'],
    ['label', { label: 'Tab\there' }, 'Remove line breaks and tabs.'],
    ['color_key', { color_key: 'blue' }, 'Choose a color.'],
    ['color_key', { color_key: '#ff0000' }, 'Choose a color.'],
    ['color_key', { color_key: '' }, 'Choose a color.'],
  ])('rejects a bad %s: %j', (field, change, message) => {
    const result = validateOrganization({ ...VALID, ...change });
    expect(result).toEqual({ ok: false, errors: { [field]: message } });
  });

  it('accepts names and labels at the length limits', () => {
    expect(validateOrganization({ name: 'x'.repeat(80), label: 'xx', color_key: 'slate' }).ok).toBe(
      true,
    );
    expect(validateOrganization({ name: 'xx', label: 'x'.repeat(24), color_key: 'slate' }).ok).toBe(
      true,
    );
  });

  it('reports every invalid field at once', () => {
    const result = validateOrganization({ name: '', label: '', color_key: 'nope' });
    expect(result).toEqual({
      ok: false,
      errors: {
        name: 'Use at least 2 characters.',
        label: 'Use at least 2 characters.',
        color_key: 'Choose a color.',
      },
    });
  });
});
