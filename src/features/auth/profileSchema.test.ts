import { displayNameSchema, profileSchema, validateDisplayName } from './profileSchema';

describe('displayNameSchema', () => {
  it.each([
    ['two characters', 'Al', 'Al'],
    ['forty characters', 'a'.repeat(40), 'a'.repeat(40)],
    ['a typical name', 'Ada Lovelace', 'Ada Lovelace'],
    ['surrounding spaces, which are trimmed', '  Ada  ', 'Ada'],
    ['accents and non-latin letters', 'Zoë Łukasz', 'Zoë Łukasz'],
  ])('accepts %s', (_label, input, expected) => {
    expect(displayNameSchema.parse(input)).toBe(expected);
  });

  it.each([
    ['an empty string', '', 'Use at least 2 characters.'],
    ['one character', 'A', 'Use at least 2 characters.'],
    ['only spaces', '    ', 'Use at least 2 characters.'],
    ['forty-one characters', 'a'.repeat(41), 'Use 40 characters or fewer.'],
    ['a line break inside', 'Ada\nLovelace', 'Remove line breaks and tabs.'],
    ['a tab inside', 'Ada\tLovelace', 'Remove line breaks and tabs.'],
  ])('rejects %s', (_label, input, message) => {
    const result = displayNameSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(validateDisplayName(input)).toBe(message);
  });
});

describe('profileSchema', () => {
  it('validates the form shape', () => {
    expect(profileSchema.parse({ displayName: ' Ada ' })).toEqual({ displayName: 'Ada' });
    expect(profileSchema.safeParse({}).success).toBe(false);
  });
});

describe('validateDisplayName', () => {
  it('returns null for a valid name', () => {
    expect(validateDisplayName('Ada')).toBeNull();
  });
});
