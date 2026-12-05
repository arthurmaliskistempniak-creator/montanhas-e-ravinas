# Sprite Vault

Visualizador de sprites de Pokémon: pixel 2D de todos os jogos disponíveis, animados, renders 3D, modelos 3D giratórios, arte oficial e ícones.

## Arquivos
| Arquivo | Função |
|---|---|
| index.html | Interface |
| server.js | Servidor (sem dependências) |
| shim.js | Catálogo das fontes de sprites |
| favicon.svg | Ícone |
| package.json | Configuração do Node |
| render.yaml | Configuração do Render |
| README.md | Este arquivo |

## Publicar
1. Crie um repositório no GitHub e envie os 7 arquivos soltos na raiz (não envie o .zip nem a pasta).
2. No Render: New > Web Service > conecte o repositório.
3. Runtime: Node | Build Command: `echo ok` | Start Command: `node server.js`
4. Plano Free e Create Web Service.

Use tudo minúsculo no Start Command (o Render roda em Linux).

## Rodar no computador
`node server.js` e abra http://localhost:3000 (Node 18 ou superior).

## Observações
- Precisa de internet: as imagens vêm direto das fontes abaixo.
- Nem todo Pokémon tem todos os sprites; os que não existem são escondidos.
- Pokémon novos aparecem quando a PokéAPI os cadastrar.

## Créditos
PokéAPI, PokeAPI/sprites, Pokémon Showdown, Pokemon-3D-api/assets e model-viewer.
Projeto de fã, sem fins lucrativos. Pokémon © Nintendo / Creatures / GAME FREAK.
