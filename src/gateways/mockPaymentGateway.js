export function createMockPaymentGateway() {
  return {
    async charge({ shouldDecline = false } = {}) {
      if (shouldDecline) {
        return { ok: false, code: 'PAYMENT_DECLINED', message: 'Payment was declined' };
      }
      return { ok: true, code: 'OK', message: 'Payment approved' };
    },

    // Mock refund: no real money moves. It only receives the amount to give back.
    async refund({ amountCents } = {}) {
      return { ok: true, code: 'OK', message: 'Refund approved', amountCents };
    },
  };
}

export default createMockPaymentGateway;
