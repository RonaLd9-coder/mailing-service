import { DEFAULT_ROLE_QUOTAS } from '../src/services/QuotaService';

describe('quotas par défaut (RG26)', () => {
  it('respecte les valeurs de la spécification', () => {
    expect(DEFAULT_ROLE_QUOTAS.ELEVE).toEqual({ messages: 10, recipients: 20 });
    expect(DEFAULT_ROLE_QUOTAS.PROFESSEUR).toEqual({ messages: 50, recipients: 300 });
    expect(DEFAULT_ROLE_QUOTAS.ADMINISTRATION).toEqual({ messages: 100, recipients: 400 });
    expect(DEFAULT_ROLE_QUOTAS.ADMIN).toEqual({ messages: 100, recipients: 400 });
  });
});
