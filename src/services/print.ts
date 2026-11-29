/** Open the system print dialog for a focused, print-styled section; users can choose Save as PDF. */
export function printElementAsPdf(element: HTMLElement, title: string): void {
  const previousTitle = document.title;
  const bodyClass = "printing-sheet";
  const targetClass = "print-sheet-target";
  const cleanup = () => {
    document.body.classList.remove(bodyClass);
    element.classList.remove(targetClass);
    document.title = previousTitle;
    window.removeEventListener("afterprint", cleanup);
  };

  document.body.classList.add(bodyClass);
  element.classList.add(targetClass);
  document.title = title;
  window.addEventListener("afterprint", cleanup, { once: true });
  window.setTimeout(() => {
    try {
      window.print();
    } catch (error) {
      cleanup();
      throw error;
    }
  }, 0);
}
