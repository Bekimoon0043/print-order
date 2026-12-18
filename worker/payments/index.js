function providerName(env) {
  return ['chapa', 'cheki'].includes(env.PAYMENT_PROVIDER) ? env.PAYMENT_PROVIDER : 'mock';
}

export async function createPayment(args, env) {
  const name = providerName(env);
  const provider = name === 'chapa'
    ? await import('./chapa.js')
    : name === 'cheki' ? await import('./cheki.js') : await import('./mock.js');
  return provider.createPayment(args, env);
}

export async function handleWebhook(request, env) {
  if (env.PAYMENT_PROVIDER !== 'chapa') {
    return new Response(JSON.stringify({ error: 'Chapa payments are not enabled' }), { status: 404 });
  }
  const provider = await import('./chapa.js');
  return provider.handleWebhook(request, env);
}

export async function verifyPayment(order, env) {
  if (env.PAYMENT_PROVIDER !== 'chapa') throw new Error('Chapa payments are not enabled');
  const provider = await import('./chapa.js');
  return provider.verifyPayment(order, env);
}

export async function verifyReceipt(order, input, env, paymentConfig) {
  if (env.PAYMENT_PROVIDER !== 'cheki') throw new Error('Receipt payments are not enabled');
  const provider = await import('./cheki.js');
  return provider.verifyReceipt(order, input, env, paymentConfig);
}

export { providerName };
