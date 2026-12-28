import Head from 'next/head'
import { Package } from 'lucide-react'
import { useState } from 'react'
import { configurado } from '../lib/auth'
import { api } from '../lib/cliente'

export function getServerSideProps() {
  return { props: { admin: configurado() } }
}

export default function Login({ admin }) {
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
      <h1>
        <Package size={32} />
        Registro de envios
      </h1>
      <section>
        <form onSubmit={entrar} className="inicio">
          <h2>Entrar na sua conta</h2>
          <label>
            Login
            <input name="login" autoCapitalize="none" autoComplete="username" required />
          </label>
          <label>
            Senha
            <input name="senha" type="password" autoComplete="current-password" required />
          </label>
          {!admin && <p>Admin indisponível. Configure LOGIN_ADMIN e SENHA_ADMIN no servidor.</p>}
          {erro && <p role="alert">{erro}</p>}
          <button className="principal" disabled={ocupado}>
            {ocupado ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
      </section>
    </main>
  )
}
