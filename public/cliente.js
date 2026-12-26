// ===== Página do cliente: "Norma do Produto" =====
// Caixa de seleção carregada com os números de carga informados
// na verificação da página principal (/admin).

const selCargas = document.getElementById('selCargas');
const msgCargas = document.getElementById('msgCargas');
const btnAtualizar = document.getElementById('btnAtualizar');

async function carregarCargas() {
  try {
    const resposta = await fetch('/api/cargas');
    const resultado = await resposta.json();

    if (!resultado.ok) throw new Error();

    const cargas = resultado.cargas || [];
    selCargas.innerHTML = '';

    if (cargas.length === 0) {
      // Nada carregado na página principal ainda
      const opcao = document.createElement('option');
      opcao.value = '';
      opcao.textContent = 'Sem cargas no momento';
      opcao.disabled = true;
      opcao.selected = true;
      selCargas.appendChild(opcao);
      selCargas.disabled = true;
      msgCargas.textContent = 'Sem cargas no momento';
      return;
    }

    selCargas.disabled = false;

    cargas.forEach((carga) => {
      const opcao = document.createElement('option');
      opcao.value = carga;
      opcao.textContent = carga;
      selCargas.appendChild(opcao);
    });

    msgCargas.textContent = `${cargas.length} carga(s) disponível(is).`;
  } catch (erro) {
    msgCargas.textContent = '❌ Não foi possível conectar ao servidor.';
    selCargas.disabled = true;
  }
}

btnAtualizar.addEventListener('click', carregarCargas);

// Carrega ao abrir a página e atualiza a cada 15 segundos
carregarCargas();
setInterval(carregarCargas, 15000);