export function configurarPool(databaseUrl) {
  const url = new URL(databaseUrl.trim())
  const neon = url.hostname.endsWith('.neon.tech')
  if (neon) {
    url.searchParams.set('sslmode', 'verify-full')
    url.searchParams.delete('statement_timeout')
  }
  return {
    connectionString: url.toString(),
    enableChannelBinding: neon && url.searchParams.get('channel_binding') !== 'disable',
    max: 3,
    connectionTimeoutMillis: 10000,
    // O PgBouncer pode rejeitar statement_timeout no pacote inicial do pg.
    query_timeout: 8000
  }
}
