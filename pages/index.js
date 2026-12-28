import Head from 'next/head'
import { useEffect, useState } from 'react'
import { Camera, Layers, Package, History, Users, LogOut, ChevronRight, ArrowLeft } from 'lucide-react'
import { sessao } from '../lib/auth'
import { api } from '../lib/cliente'
import Conferir from '../componentes/Conferir'
import Lote from '../componentes/Lote'
import Dia from '../componentes/Dia'

export async function getServerSideProps({ req, res }) {
  res.setHeader('Cache-Control', 'private, no-store')
  try {
    const user = await sessao(req)
    if (user) return { props: { user } }
  } catch {
    return { props: { falha: true } }
  }
  return { redirect: { destination: '/login', permanent: false } }
}

function Contas() {
  const [lista, listar] = useState([])
  const [erro, avisar] = useState('')
  const [ocupado, aguardar] = useState(false)
  async function carregar(dados, form) {
    aguardar(true)
    avisar('')
    try {
      if (dados) await api('usuarios', dados)
      form?.reset()
      listar(await api('usuarios'))
    } catch (e) {
      avisar(e.message)
    } finally {
      aguardar(false)
    }
  }
  useEffect(() => {
    carregar()
  }, [])
  return (
    <section>
      <h2>Contas da equipe</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          carregar(Object.fromEntries(new FormData(e.target)), e.target)
        }}
      >
        <fieldset disabled={ocupado}>
          <label>
            Login
            <input name="login" required autoCapitalize="none" />
          </label>
          <label>
            Senha inicial
            <input type="password" name="senha" autoComplete="new-password" required minLength={8} />
          </label>
          <button className="principal">Criar conta</button>
        </fieldset>
      </form>
      {erro && <p role="alert">{erro}</p>}
      {lista.map((u) => (
        <article key={u.id}>
          <header>
            <strong>{u.login}</strong>
            {u.papel === 'admin' ? (
              'Administrador'
            ) : (
              <button disabled={ocupado} onClick={() => carregar({ id: u.id, ativo: !u.ativo })}>
                {u.ativo ? 'Desativar' : 'Reativar'}
              </button>
            )}
          </header>
        </article>
      ))}
    </section>
  )
}

export default function Inicio({ user, falha }) {
  const [tela, abrir] = useState('inicio')
  const [erro, avisar] = useState('')
  const [bloqueado, bloquear] = useState(false)
  if (falha)
    return (
      <main>
        <p role="alert">Falha ao consultar a sessão. Recarregue a página.</p>
      </main>
    )
  async function sair() {
    try {
      await api('logout', {})
      location.replace('/login')
    } catch (e) {
      avisar(e.message)
    }
  }
  const menu = [
    ['um', Camera, 'Processar um', 'Confira os dados antes de salvar'],
    ['lote', Layers, 'Processar em lote', 'Fotografe várias etiquetas em sequência'],
    ['dia', History, 'Registros do dia', 'Consulte fotos e resolva pendências']
  ]
  if (user.papel === 'admin') menu.push(['contas', Users, 'Contas', 'Gerencie o acesso da equipe'])
  return (
    <main>
      <Head>
        <title>Registro de envios</title>
      </Head>
      <h1>
        <Package size={30} />
        Registro de envios
      </h1>
      <header className="barra">
        {tela !== 'inicio' && (
          <button disabled={bloqueado} onClick={() => abrir('inicio')}>
            <ArrowLeft size={18} />
            Início
          </button>
        )}
        <strong>{user.login}</strong>
        <button disabled={bloqueado} onClick={sair}>
          <LogOut size={17} />
          Sair
        </button>
      </header>
      {erro && <p role="alert">{erro}</p>}
      {tela === 'inicio' && (
        <nav className="inicio">
          {menu.map(([id, Icon, titulo, descricao]) => (
            <button key={id} onClick={() => abrir(id)}>
              <Icon />
              <span>
                {titulo}
                <small>{descricao}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </nav>
      )}
      {tela === 'contas' && user.papel === 'admin' && <Contas />}
      {tela === 'um' && <Conferir bloquear={bloquear} />}
      {tela === 'lote' && <Lote bloquear={bloquear} registros={() => abrir('dia')} />}
      {tela === 'dia' && <Dia bloquear={bloquear} />}
    </main>
  )
}
