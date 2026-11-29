// Etapa 370: prompt pronto pra colar no ChatGPT e gerar o modelo de um nicho.
export function promptChatGPT(nicho: string): string {
  return `Crie uma landing page completa em HTML (um arquivo só, com o CSS dentro de <style>, sem JavaScript e sem bibliotecas externas) para empresas do nicho "${nicho}" no Brasil. Ela vai ser um MODELO: no lugar dos dados da empresa, use exatamente estes marcadores, sem traduzir nem mudar:

{{nome}} — nome da empresa (use no <title>, no topo e no rodapé)
{{cidade}} — cidade
{{endereco}} — endereço completo
{{nota}} — nota no Google (ex.: 4,8)
{{total_avaliacoes}} — quantidade de avaliações
{{whatsapp_link}} — link do WhatsApp (use dentro de href="")
{{cta_oferta}} — um botão pronto; coloque no topo, logo abaixo da headline, ao lado do botão de WhatsApp
{{fotos}} — galeria de fotos pronta (coloque numa seção "Nossos trabalhos")
{{avaliacoes}} — cards de avaliações prontos (seção de depoimentos)
{{formulario}} — formulário de orçamento pronto (seção de contato)
{{horario}} — lista com o horário de funcionamento
{{mapa}} — mapa pronto (perto do endereço)

Regras:
- Português do Brasil, linguagem simples e direta, voltada pra quem precisa do serviço agora.
- Mobile first, bonito no celular. Cores e estilo que combinem com o nicho "${nicho}".
- Headline forte com {{nome}}, selo "★ {{nota}} no Google · {{total_avaliacoes}} avaliações" e botão "Chamar no WhatsApp" com href="{{whatsapp_link}}".
- Uma seção com 4 a 6 serviços típicos do nicho, uma com diferenciais e uma de perguntas frequentes (escreva os textos você mesmo, genéricos pro nicho, sem inventar números, prêmios ou anos de mercado).
- Os marcadores {{fotos}}, {{avaliacoes}}, {{formulario}}, {{horario}}, {{mapa}} e {{cta_oferta}} já viram blocos prontos: só coloque cada um no lugar certo, sem criar nada dentro deles.
- Se quiser estilizar o formulário, use as classes .hype-form input, .hype-form textarea e .hype-form button.
- Responda só com o código HTML completo, começando por <!DOCTYPE html>.`;
}
