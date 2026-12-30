import Head from 'next/head'
import { useEffect, useState } from 'react'
import { Camera, Layers, Package, History, Users, LogOut, ChevronRight, ArrowLeft } from 'lucide-react'
import { sessao } from '../lib/auth'
import { perfis } from '../lib/campos'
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

function Operacao({ valor, mudar, desativado }) {
  return (
    <label>
      Operação
      <select
        name="perfil"
        required
        disabled={desativado}
        defaultValue={valor === undefined ? '' : undefined}
        value={valor}
        onChange={mudar}
      >
        <option value="" disabled>
          Selecione
        </option>
        {Object.entries(perfis).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  )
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
          const form = new FormData(e.target)
          carregar({ ...Object.fromEntries(form), pode_excluir: form.has('pode_excluir') }, e.target)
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
          <Operacao />
          <label className="permissao">
            <input type="checkbox" name="pode_excluir" />
            Permitir excluir registros e fotos
          </label>
          <button className="principal">Criar conta</button>
        </fieldset>
      </form>
      {erro && <p role="alert">{erro}</p>}
      {lista.map((u) => (
        <article key={u.id}>
          <header>
            <strong>
              {u.login}
              <small>{perfis[u.perfil]}</small>
            </strong>
            {u.papel === 'usuario' && !u.perfil && (
              <Operacao
                valor=""
                desativado={ocupado}
                mudar={(e) => carregar({ id: u.id, perfil: e.target.value })}
              />
            )}
            {u.papel === 'admin' ? (
              'Administrador'
            ) : (
              <button disabled={ocupado} onClick={() => carregar({ id: u.id, ativo: !u.ativo })}>
                {u.ativo ? 'Desativar' : 'Reativar'}
              </button>
            )}
          </header>
          {u.papel === 'admin' ? (
            <small>Exclusão sempre permitida</small>
          ) : (
            <label className="permissao">
              <input
                type="checkbox"
                checked={u.pode_excluir}
                disabled={ocupado}
                onChange={(e) => carregar({ id: u.id, pode_excluir: e.target.checked })}
              />
              Permitir excluir registros e fotos
            </label>
          )}
        </article>
      ))}
    </section>
  )
}

export default function Inicio({ user, falha }) {
  const [perfil, escolher] = useState(user?.perfil || 'nb')
  const admin = user?.papel === 'admin'
  const [tela, abrir] = useState('inicio')
  const [erro, avisar] = useState('')
  const [bloqueado, bloquear] = useState(false)
  const [podeExcluir, permitir] = useState(!!user?.pode_excluir)
  useEffect(() => {
    if (admin || !user?.perfil || !['lote', 'dia'].includes(tela)) return
    let ativo = true
    async function consultar() {
      if (document.hidden) return
      try {
        const dados = await api('excluir')
        if (ativo) permitir(dados.pode_excluir)
      } catch {
        if (ativo) permitir(false)
      }
    }
    consultar()
    const timer = setInterval(consultar, 15000)
    window.addEventListener('focus', consultar)
    return () => {
      ativo = false
      clearInterval(timer)
      window.removeEventListener('focus', consultar)
    }
  }, [admin, tela, user?.perfil])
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
    ['dia', History, 'Registros do dia', 'Confira pendências e imprima a folha de expedição']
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
      {!admin && !user.perfil && (
        <p>Peça ao administrador para definir sua operação e recarregue a página.</p>
      )}
      {admin && tela === 'inicio' && <Operacao valor={perfil} mudar={(e) => escolher(e.target.value)} />}
      {(admin || user.perfil) && tela !== 'dia' && tela !== 'contas' && (tela !== 'inicio' || !admin) && (
        <strong className="operacao">{perfis[perfil]}</strong>
      )}
      {tela === 'inicio' && (admin || user.perfil) && (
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
      {tela === 'um' && <Conferir perfil={perfil} bloquear={bloquear} />}
      {tela === 'lote' && (
        <Lote
          podeExcluir={podeExcluir}
          perfil={perfil}
          login={user.login}
          bloquear={bloquear}
          registros={() => abrir('dia')}
        />
      )}
      {tela === 'dia' && <Dia perfilUsuario={user.perfil} podeExcluir={podeExcluir} admin={admin} bloquear={bloquear} />}
    </main>
  )
}
