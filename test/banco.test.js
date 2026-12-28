import { test } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { configurarPool } from '../lib/banco.js'

const host = 'ep-exemplo-pooler.us-east-2.aws.neon.tech'
const base = `postgresql://usuario:p%40ss%2Bword@${host}:5432/neondb`

for (const parametros of ['', '?sslmode=require&channel_binding=require', '?sslmode=verify-full&statement_timeout=8000']) {
  test(`Neon pooled com TLS verificado e sem statement_timeout no startup ${parametros}`, () => {
    const config = configurarPool(base + parametros)
    const url = new URL(config.connectionString)
    assert.equal(url.searchParams.get('sslmode'), 'verify-full')
    const client = new pg.Client(config)
    assert.equal(client.host, host)
    assert.equal(client.database, 'neondb')
    assert.equal(client.password, 'p@ss+word')
    assert.ok(client.ssl)
    assert.notEqual(client.ssl.rejectUnauthorized, false)
    assert.equal(client.enableChannelBinding, true)
    assert.equal(client.getStartupConf().statement_timeout, undefined)
    assert.equal(client.connectionParameters.query_timeout, 8000)
  })
}

test('Postgres local mantém a configuração de SSL', () => {
  const local = 'postgresql://localhost/envios?sslmode=disable'
  assert.equal(configurarPool(local).connectionString, local)
})
