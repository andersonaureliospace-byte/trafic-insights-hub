"use client";

// Botão "Exportar PDF" do POP público: abre a janela de impressão do navegador já no tema claro.
// Lá é só escolher "Salvar como PDF". O "Monte o nome" e o próprio botão não saem no PDF.
export function ExportPdfButton({ targetId }: { targetId: string }) {
  function exportar() {
    const el = document.getElementById(targetId);
    const tinhaLight = el?.classList.contains("light") ?? false;
    el?.classList.add("light");
    el?.classList.remove("dark");
    const voltar = () => {
      if (!tinhaLight) el?.classList.remove("light");
      window.removeEventListener("afterprint", voltar);
    };
    window.addEventListener("afterprint", voltar);
    window.print();
  }

  return (
    <button
      type="button"
      onClick={exportar}
      className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 print:hidden"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 3v12" />
        <path d="m7 10 5 5 5-5" />
        <path d="M5 21h14" />
      </svg>
      Exportar PDF
    </button>
  );
}
