// Loja de apps Docker: adicione novos itens aqui.
// { id, nome, desc, imagem, portas: { portaContainer: portaPC }, vol: ['/pasta/dados'] }
// opcionais: env, udp, faixas ([[de, ate]]), web (ex.: '8443:https')
module.exports = [
  { id: 'jellyfin', nome: 'Jellyfin', desc: 'Servidor de filmes e séries', imagem: 'jellyfin/jellyfin', portas: { 8096: 8096 }, vol: ['/config', '/media'] },
  { id: 'uptime-kuma', nome: 'Uptime Kuma', desc: 'Monitoramento de serviços', imagem: 'louislam/uptime-kuma:1', portas: { 3001: 3001 }, vol: ['/app/data'] },
  { id: 'pihole', nome: 'Pi-hole', desc: 'Bloqueador de anúncios na rede', imagem: 'pihole/pihole', portas: { 80: 8082 }, vol: ['/etc/pihole'] },
  { id: 'nextcloud', nome: 'Nextcloud', desc: 'Sua nuvem pessoal', imagem: 'nextcloud', portas: { 80: 8083 }, vol: ['/var/www/html'] },
  { id: 'vaultwarden', nome: 'Vaultwarden', desc: 'Cofre de senhas', imagem: 'vaultwarden/server', portas: { 80: 8084 }, vol: ['/data'] }
];
