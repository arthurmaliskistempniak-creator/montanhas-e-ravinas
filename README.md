# 🏔️ Montanhas e Ravinas

Plataforma gamificada de Geografia (Ensino Fundamental e Médio). Node puro, sem dependências.

Tudo em 7 arquivos, sem pastas:

| Arquivo | Para quê |
|---|---|
| `index.html` | O site inteiro (CSS, telas, jogos, painel do professor, exportação Excel) |
| `shim.js` | Compatibilidade com navegadores antigos/mobile |
| `favicon.svg` | Ícone da aba |
| `server.js` | Servidor Node puro (login, regras, questões, armazenamento) |
| `package.json` | Start script |
| `render.yaml` | Config do Render (Blueprint) |
| `README.md` | Este arquivo |

## Rodar local
`node server.js` → http://localhost:3000 (Node 20 ou mais novo)

## GitHub → Render
1. Crie um repositório no GitHub e envie os 7 arquivos na raiz (dá para arrastar em **Add file → Upload files**).

2. No Render: **New → Blueprint**, escolha o repositório (ele lê o `render.yaml`).
   Se pedir as variáveis do Google e do Supabase, pode deixar em branco.
   Alternativa manual: **New → Web Service**, Build `echo`, Start `node server.js`,
   e crie a variável `JWT_SECRET` com um texto longo e aleatório.

## ⚠️ Salvar os dados (importante)
No plano gratuito do Render, arquivos locais somem quando o serviço reinicia, dorme ou é atualizado.
Sem banco externo, **contas e notas serão perdidas**. Para persistir, crie um projeto no Supabase,
rode no SQL Editor:

    create table estado (id int primary key, dados jsonb not null);
    alter table estado enable row level security;
    grant select, insert, update on table public.estado to service_role;

e defina no Render `SUPABASE_URL` e `SUPABASE_KEY` (a chave **secreta / service_role**, nunca a pública).
O banco é guardado como um único documento JSON: serve para uma escola pequena e **uma única instância**.

## Login com Google (opcional)
1. No Google Cloud Console, crie uma credencial "ID do cliente OAuth" do tipo aplicativo da Web.
2. URI de redirecionamento: `https://SEU-APP.onrender.com/auth/google/callback`
3. Defina no Render `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.
Se usar domínio próprio, defina também `BASE_URL`. O botão só aparece quando as chaves existem.

## O que ainda NÃO tem
- Importação/sincronização com Google Classroom
- QR Code na sala (há código de 6 dígitos e link)
- Duelo 1v1 entre alunos (a Ponte é contra o computador)
- Imagens nas questões, paisagens no Detetive e trilha visual por fases na Escalada
- Opção de consulta ao passaporte no dever de casa
- Recuperação de senha
- Banco relacional (tabelas separadas em PostgreSQL)

## Privacidade
O público inclui menores: não é pedida data de nascimento. Antes de usar com turmas reais,
a escola deve avaliar as obrigações da LGPD (consentimento e política de privacidade).

## Conteúdo
As questões ficam em `server.js`, no bloco "conteúdo (questões)". Revise gabaritos e códigos BNCC antes de usar em avaliação.

## Novidades da versão 2
- Alpinista customizável e acampamento andável (toque, setas ou WASD) na sala de espera, com reações.
- Professor: QR code, modo telão, pódio, pegadinhas da turma, remover aluno da sala e botão de compartilhar no Google Classroom (só compartilha o link; não importa turmas nem envia notas).
- Aluno: sons (com mudo), combo de acertos, medalhas, revisão dos erros, Duelo 1v1 e Trilha Vertical.
- Perguntas com ilustrações de paisagens (jogo "Olhar de Geógrafo" e expedição oficial).
- As posições no acampamento ficam só na memória do servidor, sem gravar no banco.


## Novidades da versão 3
- Acampamento: bichinhos, dancinhas, cenários e clima escolhidos pelo professor, cristais e um baú escondido.
- Professor: pausar, sortear aluno, títulos no pódio e importação de perguntas coladas como texto.
- Aluno: poderes (+15s, cortar 2, corda de resgate), eventos surpresa nas salas, modo treino, coleção de figurinhas e mapa-múndi de conquistas.
- Novos modos: Chefão Iéti (cooperativo), Quiz no chão, Guerra de cordadas e o jogo "Que lugar sou eu?".
- Correção: o estúdio agora salva Carta de Crise e Rota.

Formato para importar (linha em branco separa; `*` marca a certa; `=` é a explicação):

    Qual é a capital do Brasil?
    *Brasília
    Salvador
    = Capital desde 1960.
