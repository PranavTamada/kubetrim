const schemas = require('../../src/validators/schemas');

describe('request schemas', () => {
  test('create applies the provider default', () => {
    expect(schemas.createCluster.parse({ name: 'prod' })).toEqual({ name: 'prod', provider: 'aws' });
  });

  test('update never injects defaults (regression: renaming reset provider to aws)', () => {
    expect(schemas.updateCluster.parse({ name: 'renamed' })).toEqual({ name: 'renamed' });
  });

  test('update rejects empty and unknown fields', () => {
    expect(schemas.updateCluster.safeParse({}).success).toBe(false);
    expect(schemas.updateCluster.safeParse({ owner: 'x' }).success).toBe(false);
  });

  test('export statuses are split and validated', () => {
    expect(schemas.exportQuery.parse({ statuses: 'at-risk, oversized' }).statuses).toEqual(['at-risk', 'oversized']);
    expect(schemas.exportQuery.safeParse({ statuses: 'bogus' }).success).toBe(false);
  });

  test('cluster names are restricted to safe characters', () => {
    expect(schemas.createCluster.safeParse({ name: '<script>' }).success).toBe(false);
  });

  test('register normalises email case and whitespace', () => {
    const v = schemas.register.parse({ name: 'Al', email: '  Al@Example.COM ', password: 'longenough' });
    expect(v.email).toBe('al@example.com');
  });
});
