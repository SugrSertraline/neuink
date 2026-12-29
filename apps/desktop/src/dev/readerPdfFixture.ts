export const experimentRows = ['Model|Accuracy|Latency', 'Baseline|82.4%|36 ms', 'Attention model|91.2%|28 ms', 'Proposed method|94.8%|19 ms'];

export const forecastRows = [
  'Tasks|Dataset|Dim|Series Length|Dataset Size|Frequency|Forecastability*|Information',
  'Long-term Forecasting|ETTm1|7|{96, 192, 336, 720}|(34465, 11521, 11521)|15min|0.46|Temperature',
  'Long-term Forecasting|ETTm2|7|{96, 192, 336, 720}|(34465, 11521, 11521)|15min|0.55|Temperature',
  'Long-term Forecasting|ETTh1|7|{96, 192, 336, 720}|(8545, 2881, 2881)|15 min|0.38|Temperature',
  'Long-term Forecasting|ETTh2|7|{96, 192, 336, 720}|(8545, 2881, 2881)|15 min|0.45|Temperature',
  'Long-term Forecasting|Electricity|321|{96, 192, 336, 720}|(18317, 2633, 5261)|Hourly|0.77|Electricity',
  'Long-term Forecasting|Traffic|862|{96, 192, 336, 720}|(12185, 1757, 3509)|Hourly|0.68|Transportation',
  'Long-term Forecasting|Weather|21|{96, 192, 336, 720}|(36792, 5271, 10540)|10 min|0.75|Weather',
  'Long-term Forecasting|Solar-Energy|137|{96, 192, 336, 720}|(36601, 5161, 10417)|10min|0.33|Electricity',
  'Short-term Forecasting|PEMS03|358|12|(15617,5135,5135)|5min|0.65|Transportation',
  'Short-term Forecasting|PEMS04|307|12|(10172,3375,3375)|5min|0.45|Transportation',
  'Short-term Forecasting|PEMS07|883|12|(16911,5622,5622)|5min|0.58|Transportation',
  'Short-term Forecasting|PEMS08|170|12|(10690,3548,265)|5min|0.52|Transportation',
  'Short-term Forecasting|M4-Yearly|1|6|(23000, 0, 23000)|Yearly|0.43|Demographic',
  'Short-term Forecasting|M4-Quarterly|1|8|(24000, 0, 24000)|Quarterly|0.47|Finance',
  'Short-term Forecasting|M4-Monthly|1|18|(48000, 0, 48000)|Monthly|0.44|Industry',
  'Short-term Forecasting|M4-Weakly|1|13|(359, 0, 359)|Weakly|0.43|Macro',
  'Short-term Forecasting|M4-Daily|1|14|(4227, 0, 4227)|Daily|0.44|Micro',
  'Short-term Forecasting|M4-Hourly|1|48|(414, 0, 414)|Hourly|0.46|Other',
];

function forecastTable() {
  return [
    '0.93 0.95 0.97 rg 48 591 498 16 re f',
    '0.23 0.29 0.37 RG 0.65 w 48 607 m 546 607 l S 48 591 m 546 591 l S 48 471 m 546 471 l S 48 321 m 546 321 l S',
    '0.12 0.16 0.22 rg',
    ...forecastRows.flatMap((row, i) => row.split('|').map((cell, j) =>
      `BT /F1 6.6 Tf ${[51, 127, 174, 193, 255, 331, 374, 438][j]} ${596 - i * 15} Td (${cell}) Tj ET`)),
  ];
}

/** Small, original PDF fixture. Actual PDF.js rendering and text selection, without workspace files or a network download. */
export function readerPdfFixture(withReferences = false, brokenReference = false, twoColumnReferences = false, withTable = false, forecast = false) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R 10 0 R] /Count 4 >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (let page = 0; page < 4; page++) {
    const body = twoColumnReferences && page === 3 ? [
      'BT /F1 12 Tf 48 651 Td ([1] Left-column paper. Smith 2024.) Tj ET',
      'BT /F1 12 Tf 312 651 Td ([12] Right-column paper. Lee 2026.) Tj ET',
      'BT /F1 12 Tf 48 627 Td (Evidence about the left column.) Tj ET',
      'BT /F1 12 Tf 312 627 Td (Evidence about the right column.) Tj ET'
    ] : Array.from({length: 14}, (_, i) => `BT /F1 12 Tf 48 ${651 - i * 24} Td (${withReferences && page === 0 && i === 0 ? twoColumnReferences ? 'Compare [1] and [12].' : 'Compare Figure 3 and reference [1].' : withReferences && page === 3 && i === 0 ? '[1] NeuInk reading study. Comparing research evidence. 2026.' : i % 3 === 0 ? 'Evidence from multiple sources can be compared in a shared research note.' : i % 3 === 1 ? 'Keep the original document readable while navigating between papers.' : 'Select text, search within the PDF, and keep your current reading position.'}) Tj ET`);
    const lines = [
      '0.12 0.32 0.54 rg 40 694 515 104 re f',
      `BT /F1 23 Tf 1 1 1 rg 58 759 Td (Reading across research papers) Tj ET`,
      `BT /F1 11 Tf 1 1 1 rg 58 723 Td (NEUINK / READING STUDY / PAGE ${page + 1}) Tj ET`,
      '0.16 0.20 0.27 rg',
      ...(forecast && page === 2 ? body.slice(0, 2) : withTable ? body.slice(0, 6) : body),
      ...(forecast && page === 2 ? forecastTable() : withTable ? [
        'BT /F1 11 Tf 48 502 Td (Table 1. Model comparison on the evaluation set) Tj ET',
        '0.93 0.95 0.97 rg 48 454 498 32 re f',
        '0.30 0.35 0.42 RG 0.8 w 48 486 m 546 486 l S 48 454 m 546 454 l S 48 422 m 546 422 l S 48 390 m 546 390 l S 48 358 m 546 358 l S',
        '0.16 0.20 0.27 rg',
        ...experimentRows.flatMap((row, rowIndex) =>
          row.split('|').map((cell, column) => `BT /F1 12 Tf ${[58, 280, 430][column]} ${466 - rowIndex * 32} Td (${cell}) Tj ET`)),
      ] : []),
      '0.55 0.72 0.80 rg 48 172 110 110 re f', '0.70 0.66 0.80 rg 182 172 110 80 re f',
      '0.50 0.68 0.63 rg 316 172 110 134 re f', '0.76 0.69 0.59 rg 450 172 96 64 re f',
      `BT /F1 11 Tf 0.25 0.30 0.38 rg 48 130 Td (Figure ${page + 1}. Research evidence grouped by source.) Tj ET`
    ].join('\n');
    const annotations = withReferences && page === 0 ? twoColumnReferences
      ? '/Annots [<< /Type /Annot /Subtype /Link /Rect [104 646 111 665] /Border [0 0 0] /Dest [10 0 R /XYZ 48 651 null] /Contents ([1]) >> << /Type /Annot /Subtype /Link /Rect [144 646 158 665] /Border [0 0 0] /Dest [10 0 R /XYZ 312 651 null] /Contents ([12]) >>]'
      : `/Annots [<< /Type /Annot /Subtype /Link /Rect [95 646 144 665] /Border [0 0 0] /Dest [8 0 R /XYZ 48 306 null] /Contents (Figure 3) >> ${brokenReference ? '<< /Type /Annot /Subtype /Link /Rect [228 646 236 665] /Border [0 0 0] /Dest (missing.citation.2026) >>' : ''}]` : '';
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + page * 2} 0 R ${annotations} >>`, `<< /Length ${lines.length} >>\nstream\n${lines}\nendstream`);
  }
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}
