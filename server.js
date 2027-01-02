// ===== Utilitários =====
function enviarJSON(res, status, objeto) {
  const corpo = JSON.stringify(objeto);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(corpo),
    // Respostas de API podem conter dados operacionais ou tokens de sessão.
    // Impede armazenamento em cache pelo navegador e caches intermediários.
    'Cache-Control': 'no-store',
  });
  res.end(corpo);
}