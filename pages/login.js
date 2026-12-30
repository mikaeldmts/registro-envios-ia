import Head from 'next/head'
import { Package, Eye, EyeOff, ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { configurado } from '../lib/auth'
import { api } from '../lib/cliente'

export function getServerSideProps() {
  return { props: { admin: configurado() } }
}

export default function Login({ admin }) {
  const [visivel, mostrar] = useState(false)
  const [erro, avisar] = useState('')
  const [ocupado, aguardar] = useState(false)
  async function entrar(e) {
    e.preventDefault()
    aguardar(true)
    try {
      await api('login', Object.fromEntries(new FormData(e.target)))
      location.replace('/')
    } catch (e) {
      avisar(e.message)
      aguardar(false)
    }
  }
  return (
    <main className="login">
      <Head>
        <title>Entrar · Registro de envios</title>
      </Head>
      <div className="marca">
        <h1>
          <Package size={32} />
          Registro de envios
        </h1>
        <p>NB (J&amp;T) · Divine Pro</p>
      </div>
      <section>
        <form onSubmit={entrar} className="inicio">
          <h2>Entrar na sua conta</h2>
          <label>
            Login
            <input name="login" autoCapitalize="none" autoComplete="username" required />
          </label>
          <div>
            <label htmlFor="senha">Senha</label>
            <div className="senha">
              <input id="senha" name="senha" type={visivel ? 'text' : 'password'} autoComplete="current-password" required />
              <button type="button" aria-label={visivel ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => mostrar(!visivel)}>
                {visivel ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
          </div>
          {!admin && <p>Admin indisponível. Configure LOGIN_ADMIN e SENHA_ADMIN no servidor.</p>}
          {erro && <p role="alert">{erro}</p>}
          <button className="principal" disabled={ocupado}>
            {ocupado ? 'Entrando…' : 'Entrar'}
            {!ocupado && <ArrowRight size={18} />}
          </button>
        </form>
      </section>
    </main>
  )
}
