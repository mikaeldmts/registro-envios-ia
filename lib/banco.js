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

import pg from 'pg'
let pool
const tabelas = new WeakMap()

export function banco() {
  if (!pool) {
    pool = new pg.Pool(configurarPool(process.env.DATABASE_URL))
    pool.on('error', (e) => console.error('Conexão PostgreSQL', e.code))
  }
  return pool
}

export function prepararTabela(db) {
  if (tabelas.has(db)) return tabelas.get(db)
  const pronta = db
    .query(
      `CREATE TABLE IF NOT EXISTS envios (
    id BIGSERIAL PRIMARY KEY,
    data_hora TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    codigo_rastreio TEXT NOT NULL UNIQUE,
    transportadora TEXT NOT NULL,
    colaborador TEXT NOT NULL,
    pedido TEXT,
    nf TEXT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`
    )
    .then(async () => {
      await db.query(`CREATE TABLE IF NOT EXISTS usuarios (
      id BIGSERIAL PRIMARY KEY, login TEXT UNIQUE NOT NULL, senha_hash TEXT NOT NULL,
      papel TEXT NOT NULL DEFAULT 'usuario' CHECK(papel IN ('admin','usuario')),
      ativo BOOLEAN NOT NULL DEFAULT true, criado_em TIMESTAMPTZ DEFAULT now())`)
      await db.query(`CREATE TABLE IF NOT EXISTS sessoes (
      token TEXT PRIMARY KEY, usuario_id BIGINT REFERENCES usuarios NOT NULL,
      expira TIMESTAMPTZ NOT NULL DEFAULT now()+interval '12 hours')`)
      await db.query(`CREATE TABLE IF NOT EXISTS fotos (
      id UUID PRIMARY KEY, criado_em TIMESTAMPTZ DEFAULT now(),
      dia DATE NOT NULL DEFAULT (now() AT TIME ZONE 'America/Fortaleza')::date,
      usuario_id BIGINT REFERENCES usuarios NOT NULL, imagem BYTEA NOT NULL,
      mime TEXT DEFAULT 'image/jpeg', tamanho INT GENERATED ALWAYS AS (octet_length(imagem)) STORED,
      status TEXT NOT NULL DEFAULT 'pendente' CHECK(status IN ('pendente','processando','registrado','erro')),
      tentativas INT DEFAULT 0, inicio TIMESTAMPTZ, ultimo_erro TEXT DEFAULT 'Aguardando leitura',
      envio_id BIGINT REFERENCES envios, campos JSONB)`)
      await db.query(
        `ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS pode_excluir BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS perfil TEXT CHECK (perfil IN ('nb','divine'))`
      )
      await db.query(`ALTER TABLE fotos
        ADD COLUMN IF NOT EXISTS perfil TEXT CHECK (perfil IN ('nb','divine')),
        ADD COLUMN IF NOT EXISTS revisao BOOLEAN NOT NULL DEFAULT false`)
      await db.query(`ALTER TABLE envios
        ADD COLUMN IF NOT EXISTS perfil TEXT CHECK (perfil IN ('nb','divine')),
        ADD COLUMN IF NOT EXISTS cliente TEXT, ADD COLUMN IF NOT EXISTS volume TEXT`)
      await db.query(`ALTER TABLE fotos
        ADD COLUMN IF NOT EXISTS muza_ate TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS claim_hash TEXT,
        ADD COLUMN IF NOT EXISTS claim_ate TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS muza_reivindicada_em TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS muza_falhou_em TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS individual BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS origem TEXT,
        ADD COLUMN IF NOT EXISTS concluida_em TIMESTAMPTZ`)
      await db.query(`ALTER TABLE envios ADD COLUMN IF NOT EXISTS origem TEXT,
        ADD COLUMN IF NOT EXISTS concluida_em TIMESTAMPTZ`)
      await db.query(`CREATE TABLE IF NOT EXISTS correcoes_perfil (
        id BIGSERIAL PRIMARY KEY, foto_id UUID NOT NULL REFERENCES fotos(id) ON DELETE CASCADE,
        perfil_origem TEXT NOT NULL, perfil_corrigido TEXT NOT NULL, transportadora TEXT NOT NULL,
        origem TEXT NOT NULL CHECK (origem IN ('muza','groq','manual')),
        corrigido_em TIMESTAMPTZ NOT NULL DEFAULT now())`)
      await db.query('CREATE INDEX IF NOT EXISTS fotos_muza ON fotos(muza_ate) WHERE muza_ate IS NOT NULL')
      await db.query('CREATE INDEX IF NOT EXISTS fotos_dia ON fotos(dia)')
      await db.query('CREATE INDEX IF NOT EXISTS fotos_envio ON fotos(envio_id)')
    })
    .catch((erro) => {
      tabelas.delete(db)
      throw erro
    })
  tabelas.set(db, pronta)
  return pronta
}

export async function transacao(db, executar) {
  // PGlite expõe transaction diretamente. No pool pg, reserve uma única conexão.
  if (db.transaction) return db.transaction(executar)
  const cliente = await db.connect()
  try {
    await cliente.query('BEGIN')
    const resultado = await executar(cliente)
    await cliente.query('COMMIT')
    return resultado
  } catch (erro) {
    await cliente.query('ROLLBACK')
    throw erro
  } finally {
    cliente.release()
  }
}
