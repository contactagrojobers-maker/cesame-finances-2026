/* Outils Excel partagés : chargement de la bibliothèque (seulement au moment du besoin),
   mise en forme standard des feuilles et téléchargement du fichier. */
window.CesameExcel = (() => {
  let loading = null;
  function load() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'vendor/exceljs.min.js?v=4.4.0';
        script.onload = () => resolve(window.ExcelJS);
        script.onerror = () => { loading = null; reject(Error('Impossible de charger le module Excel. Vérifiez la connexion Internet et réessayez.')); };
        document.head.appendChild(script);
      });
    }
    return loading;
  }
  const GREEN = 'FF0B7A5B', LIGHT = 'FFE8F5EF', RED = 'FFFDECEA';
  /* Crée une feuille avec en-tête coloré, première ligne figée, filtres et formats. */
  function sheet(workbook, name, columns, rows, options = {}) {
    const ws = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }], properties: { defaultRowHeight: 18 } });
    ws.columns = columns.map(col => ({ header: col.header, key: col.key, width: col.width || 16, style: col.money ? { numFmt: '#,##0 "FCFA"' } : col.date ? { numFmt: 'dd/mm/yyyy' } : col.numFmt ? { numFmt: col.numFmt } : {} }));
    rows.forEach(row => {
      const added = ws.addRow(row);
      if (options.highlight && options.highlight(row)) added.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: RED } }; });
    });
    const header = ws.getRow(1);
    header.height = 22;
    header.eachCell(cell => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
      cell.alignment = { vertical: 'middle', wrapText: true };
    });
    if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
    return ws;
  }
  async function download(workbook, filename) {
    const buffer = await workbook.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const link = document.createElement('a');
    link.href = url; link.download = filename;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  /* Date « AAAA-MM-JJ » → vraie date Excel (triable), ou vide. */
  const toDate = value => { if (!value) return null; const d = new Date(`${String(value).slice(0, 10)}T12:00:00`); return isNaN(d) ? null : d; };
  return { load, sheet, download, toDate, colors: { GREEN, LIGHT, RED } };
})();
