# Registro de envios

Protótipo mobile-first para conferir etiquetas de expedição. Usa Next.js, rotas de API em Node.js, Groq e PostgreSQL no Neon.

## Rodar localmente

Use Node.js 24 e npm. Na raiz do projeto, execute

```sh
npm ci
cp .env.example .env.local
```

Substitua os exemplos em `.env.local`. Reinicie o servidor depois de alterar as variáveis.

| Variável | Uso no servidor |
| --- | --- |
| `DATABASE_URL` | URL PostgreSQL do Neon com SSL. Prefira a conexão pooled e um usuário com permissão para criar a tabela, consultar e inserir. Sem ela, a lista e a gravação ficam indisponíveis. |
| `GROQ_API_KEY` | Chave da Groq com acesso ao modelo de visão `qwen/qwen3.8-27b`. Deixe em branco para trabalhar manualmente. |

Execute `npm run dev` e abra [localhost:3000](http://localhost:3000). Para validar, rode `npm test` e `npm run build`. Use `npm start` após o build para servir a versão de produção. Os testes usam PostgreSQL em memória (PGlite) e simulam a Groq, sem consumir créditos nem alterar o Neon.

## Fluxo

1. Informe o colaborador e selecione a transportadora. O padrão é J&T Express.
2. Fotografe a etiqueta, envie uma imagem ou escolha o preenchimento manual. O navegador reduz a imagem para JPEG de até 2.200 px no lado maior. A rota `/api/ler` envia a foto à API de chat da Groq e pede somente os quatro campos operacionais, com `null` em caso de dúvida.
3. Toque na foto para ampliar. Confira o rastreio, a transportadora, a NF e especialmente o pedido manuscrito. Se a transportadora não for identificada, permanece a seleção inicial. Uma nova leitura completa códigos vazios. Apague um código para relê-lo. Se faltar a chave, ela for inválida, a foto estiver ilegível ou ocorrer timeout ou limite de requisições, continue manualmente.
4. Confirme para gravar ou descarte para voltar. Colaborador, transportadora e rastreio são obrigatórios. Pedido e NF podem ficar vazios. Os códigos aceitam até 80 caracteres, com letras sem acento, números, ponto, barra, hífen e sublinhado. O rastreio é convertido para maiúsculas e duplicatas são recusadas. O colaborador permanece preenchido para o próximo envio.
5. A primeira leitura ou gravação válida de cada instância executa `CREATE TABLE IF NOT EXISTS envios`. O banco gera os horários. A lista mostra os 20 envios mais recentes em ordem decrescente, no fuso do aparelho. Use o botão de atualizar para ver registros de outros operadores.

## Publicar na Vercel


Importe o repositório com a branch de produção `main` e o preset Next.js. Configure as duas variáveis no ambiente de produção, sem prefixo público, e faça o deploy. Não é necessária migração manual. Restrinja o acesso à equipe antes de usar dados reais. Valide o acesso ao modelo com uma etiqueta fictícia, confirme o registro no Neon e repita o rastreio para verificar a recusa.

## Privacidade e limites

- A aplicação processa a foto em memória, sem gravá-la em disco, banco ou logs. A prévia fica no navegador até confirmar, descartar, substituir a foto ou sair da página. A câmera do aparelho pode manter uma cópia conforme o sistema.
- A imagem inteira pode conter dados pessoais e é transmitida à Groq na leitura automática. Confira as políticas de retenção do provedor e cubra dados pessoais antes de fotografar. O prompt proíbe extrair dados de clientes. A aplicação só aceita os campos operacionais e o colaborador, mas não consegue garantir que um código digitado ou lido por engano não seja um dado pessoal.
- A leitura visual pode errar, especialmente com manuscritos, letras pequenas e códigos de barras. Não há decodificador de barras dedicado. A câmera e os formatos de imagem suportados dependem do navegador. Use HTTPS no celular.
- O tempo de espera pela Groq é de 20 segundos. A disponibilidade do modelo e os limites dependem da conta. Recarregar a página perde o rascunho. Se a conexão cair ao confirmar, atualize a lista antes de tentar de novo.
- Não há login, controle de acesso por operador, limite local de requisições ou edição após confirmar. Uma URL aberta permite consultar e incluir envios e consumir a cota da Groq.
