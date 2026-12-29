# Registro de envios

Aplicativo mobile-first em Next.js com APIs Node.js, Neon PostgreSQL e visão da Groq. Use Node.js 24 e npm.

## Configuração

```sh
npm ci
cp .env.example .env.local
openssl rand -hex 32
```

Preencha `.env.local` com valores próprios. Use a saída aleatória do último comando para o segredo da sessão. Os exemplos são fictícios e públicos. Nunca os reutilize em produção. Reinicie o servidor depois de alterar as variáveis.

| Variável no servidor | Finalidade |
| --- | --- |
| `DATABASE_URL` | URL PostgreSQL do Neon. Prefira o endpoint pooled com TLS verificado. |
| `GROQ_API_KEY` | Acesso a `qwen/qwen3.8-27b` no endpoint OpenAI da Groq. Sem chave, a foto fica salva e a conferência manual continua disponível. |
| `GROQ_API_KEY_2`, `GROQ_API_KEY_3`, `GROQ_API_KEY_4`, `GROQ_API_KEY_5`, `GROQ_API_KEY_6` | Chaves adicionais opcionais da Groq, usadas em ordem numérica. |
| `LOGIN_ADMIN` | Login reservado ao administrador, diferente dos logins da equipe. |
| `SENHA_ADMIN` | Senha forte e exclusiva do administrador. Sem um dos dois valores, a tela avisa que o admin está indisponível. Contas comuns existentes continuam funcionando. |
| `SESSION_SECRET` | Segredo aleatório com pelo menos 32 caracteres. Obrigatório para entrar. Trocar o segredo invalida as sessões existentes. |

Rode `npm run dev` e abra [localhost:3000](http://localhost:3000). Use HTTPS no celular, inclusive para acessar a câmera. Para validar, rode `npm test` e `npm run build`. Use `npm start` após o build. Os testes usam PostgreSQL em memória (PGlite) e simulam a Groq.

Na Vercel, use o preset Next.js, a branch `main` e as variáveis em Production, sem prefixo público. Faça novo deploy após configurá-las. A primeira conexão inicializa tabelas e índices automaticamente, preservando `envios`. O usuário do banco precisa de permissão para criar e alterar tabelas e criar índices, usar sequências, consultar, inserir, atualizar e excluir sessões. Valide com etiquetas fictícias antes de usar dados pessoais.

## Rotação de chaves da Groq

Configure de uma a seis chaves no servidor, sem prefixo `NEXT_PUBLIC_`. Cada leitura começa na primeira chave disponível, na ordem da tabela. Variáveis ausentes, vazias, repetidas ou com marcadores como `placeholder`, `sua_chave_aqui` ou `gsk_xxxxx` são ignoradas.

Em caso de limite (HTTP 429), cota, autenticação ou permissão da chave, o servidor tenta a próxima com a mesma foto salva e o mesmo perfil. Cada chave é usada no máximo uma vez por leitura, com 20 segundos no total. Erros de imagem ou de conexão não disparam rotação. Chaves da mesma organização podem compartilhar limites.

Se não houver chave disponível ou todas forem recusadas, a foto fica pendente. A fila pausa as leituras e mantém os uploads. Após corrigir o acesso ou renovar a cota, use **Reanalisar fotos do dia**. O sistema não exibe chaves nem repassa mensagens de erro do provedor.

## Acesso

O primeiro login do administrador cria sua linha em `usuarios`. A credencial de admin é verificada pelas variáveis a cada login. Somente o administrador usa **Contas** para criar, desativar ou reativar usuários comuns. Logins são normalizados para minúsculas. As senhas iniciais têm entre 8 e 512 caracteres. O banco guarda hashes scrypt com sal aleatório. Não existe cadastro público.

Selecione **NB (J&T)** ou **Divine Pro** ao criar a conta. Após a atualização, o admin deve atribuir a operação das contas antigas em **Contas** antes de elas acessarem os registros. A migração aditiva ocorre na primeira conexão. Fotos e envios antigos sem perfil ficam restritos ao admin. O admin escolhe a operação na tela inicial para fotografar e pode filtrar a tabela por operação. A reanálise usa o perfil salvo na foto (NB para fotos antigas sem perfil).

Na NB, confira o pedido manuscrito perto do logo J&T e a NF pequena no rodapé. Na Divine Pro, confira os números impressos junto ao QR code e ao código de barras da Total Express.

A sessão usa token aleatório de 256 bits, com HMAC no banco, validade de 12 horas e cookie HttpOnly, SameSite=Lax e Secure em produção. Sair ou desativar a conta revoga o acesso. Ao mudar a senha de admin, troque também `SESSION_SECRET` se precisar encerrar as sessões atuais.

## Operação

- **Processar um** salva a foto, faz a leitura e aguarda confirmação. Confira especialmente o pedido manuscrito. Outra leitura preenche campos vazios e deixa a foto anterior no histórico. Cancelar a conferência mantém a foto salva. Também é possível preencher sem foto. Rastreio e transportadora são obrigatórios, pedido e NF são opcionais na confirmação manual. Códigos aceitam até 80 caracteres, letras sem acento, números, ponto, barra, hífen e sublinhado.
- **Processar em lote** mantém a câmera aberta quando disponível. Se o navegador bloquear a câmera, use o seletor. O contador distingue capturas de fotos salvas. Encerre o lote para acompanhar o resumo. Aguarde os uploads e reenvie os que falharem antes de sair. Cada captura tem identificador próprio para repetir o envio com segurança.
- **Flash no lote** alterna entre desligado, automático (só no escuro) e lanterna contínua. O botão só aparece em câmeras compatíveis e pode ficar indisponível no iPhone com Safari.
- **Registros do dia** usa o dia de chegada da foto ao banco em America/Fortaleza. Envios sem foto usam a data de registro. Toque para consultar, ampliar ou resolver pendências. A tabela mostra uma linha por foto com o login de quem fotografou. Amarelo indica pendência, verde indica conclusão e salmão indica revisão. A fila atualiza a tabela no lote e a consulta diária é renovada a cada quatro segundos.
- **Reanalisar fotos do dia** tenta apenas fotos sem registro ou com registro incompleto. Isso inclui fotos aguardando conferência individual. O modo automático exige os seis campos para criar um envio. Campos incertos ficam nulos. Um rastreio já cadastrado na mesma operação vincula a foto ao envio correspondente e preserva os valores preenchidos. O rastreio continua único no banco. Conflitos entre operações não vinculam fotos nem compartilham dados. Sem foto, repetir rastreio retorna conflito. O relatório conta fotos, inclusive as vinculadas a envios existentes.
- O navegador mantém filas separadas de upload e leitura, uma leitura por vez por fila. Uma leitura interrompida no servidor pode ser retomada após dois minutos.

## Exclusão de registros

O admin sempre pode excluir. Em **Contas**, marque **Permitir excluir registros e fotos** na criação ou altere a permissão de uma conta existente. O padrão é desativado. A API verifica a permissão e a operação em cada exclusão.

Na tabela do lote ou do dia, use **Excluir** na linha ou marque várias linhas e use **Excluir selecionados**. Confira a quantidade antes de confirmar. A exclusão é permanente e inclui as fotos selecionadas. Quando várias fotos compartilham um rastreio, o envio permanece até a última foto ser excluída. Se qualquer linha estiver fora do acesso da conta ou indisponível, nenhuma será removida.

## Privacidade e limites

As fotos contêm dados pessoais. A rota `/api/fotos` exige sessão, responde com `private, no-store` e não oferece URL pública. A leitura envia a imagem inteira à Groq. O prompt pede apenas pedido, NF, nome do destinatário, volume, transportadora e rastreio, mas a IA pode errar. Cubra dados desnecessários, confira as políticas do provedor e defina uma política de retenção e descarte para fotos, registros e backups. Não há exclusão automática de fotos. Restrinja contas à equipe autorizada e considere limitar tentativas de login na infraestrutura.

O navegador reduz o lado maior para até 1.600 px e gera JPEG com qualidade inicial 0,8. Cada imagem ocupa espaço em `bytea` no Postgres, além de índices, WAL e backups. Por exemplo, 10 mil fotos de 300 KB somam cerca de 3 GB apenas de imagens. Monitore o plano Neon e considere object storage privado com acesso autenticado se o volume crescer.

As filas rodam na aba aberta, sem trabalhador persistente nem limite global entre dispositivos. Fechar ou recarregar perde alterações ainda não confirmadas e fotos que não terminaram o upload. As fotos já salvas sobrevivem a falhas da IA e podem ser recuperadas por dia. A câmera do aparelho pode guardar cópias locais. Não há decodificador dedicado de códigos de barras.

deploy: login, fotos persistentes, lote e recheck (28/12/2026).
deploy: flash automático e lanterna no lote (28/12/2026).
