// The same wire format drives the mock, generated clients and consumer checks.
export const receipt = { state: 'ready' };
export const receiptSchema = {
  title: 'Receipt', type: 'object', additionalProperties: false,
  properties: { state: { type: 'string', enum: ['ready'] } }, required: ['state'],
};
export const spec = {
  openapi: '3.0.3',
  info: { title: 'Timmy Case Catalog', description: 'Read the local creative case state.', version: '1.0.0' },
  servers: [{ url: 'http://127.0.0.1' }],
  paths: { '/catalog': { get: {
    operationId: 'readCatalog', description: 'Read the case state.',
    responses: { 200: { description: 'Current case state', content: { 'application/json': {
      schema: { $ref: '#/components/schemas/Receipt' }, example: receipt,
    } } } },
  } } }, components: { schemas: { Receipt: receiptSchema } },
};
