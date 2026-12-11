import ExcelJS from 'exceljs';

export interface StockExcelRow {
  name: string;
  sku: string | null;
  stock: number;
  /** Precio real del catalogo (Product.costPrice). */
  costPrice: number;
}

/** Excel del stock actual de un inventario: producto, SKU, stock, precio real y valor del stock al precio real. */
export async function buildStockWorkbook(ownerLabel: string, generatedAt: string, rows: StockExcelRow[]): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Stock actual');

  sheet.addRow([`Stock actual - ${ownerLabel}`]).font = { bold: true, size: 14 };
  sheet.addRow([`Generado el ${generatedAt}`]).font = { color: { argb: 'FF666666' } };
  sheet.addRow([]);

  const header = sheet.addRow(['Producto', 'SKU', 'Stock', 'Precio real', 'Valor al precio real']);
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6EEF8' } };
  });

  const firstRow = header.number + 1;

  for (const row of [...rows].sort((a, b) => a.name.localeCompare(b.name))) {
    const added = sheet.addRow([row.name, row.sku ?? '', row.stock, row.costPrice, null]);
    added.getCell(5).value = { formula: `C${added.number}*D${added.number}`, result: row.stock * row.costPrice };
  }

  const lastRow = sheet.lastRow?.number ?? header.number;
  const total = sheet.addRow([
    'Total',
    '',
    { formula: `SUM(C${firstRow}:C${lastRow})`, result: rows.reduce((sum, row) => sum + row.stock, 0) },
    '',
    { formula: `SUM(E${firstRow}:E${lastRow})`, result: rows.reduce((sum, row) => sum + row.stock * row.costPrice, 0) },
  ]);
  total.font = { bold: true };

  sheet.columns = [{ width: 40 }, { width: 14 }, { width: 10 }, { width: 14 }, { width: 22 }];
  sheet.getColumn(4).numFmt = '#,##0.00';
  sheet.getColumn(5).numFmt = '#,##0.00';

  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
