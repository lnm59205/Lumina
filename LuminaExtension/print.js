(async () => {
  const token = location.hash.slice(1);
  const label = document.querySelector("#name");
  const button = document.querySelector("#save");
  try {
    const data = await chrome.runtime.sendMessage({type:"PRINT_JOB",token});
    if (!data?.pages?.length) throw Error();
    history.replaceState(null,"",location.pathname);
    document.title = data.name.replace(/\.pdf$/i,"") + " - " + data.lang;
    label.textContent = document.title;
    const frag = document.createDocumentFragment();
    data.pages.forEach((page,i) => {
      const section = document.createElement("section");
      const title = document.createElement("h2");
      title.textContent = data.name + " · " + data.lang + " / Trang " + (i+1) + " trên " + data.pages.length;
      section.append(title);
      for (const line of page) {
        const p = document.createElement("p");
        p.dir = "auto";
        p.textContent = line;
        section.append(p);
      }
      frag.append(section);
    });
    document.querySelector("#printout").append(frag);
    button.disabled = false;
    button.onclick = () => window.print();
  } catch {
    label.textContent = "Phiên in đã hết hạn. Hãy bấm Xuất bản dịch từ tab PDF.";
  }
})();
