const fonts = {
  normal: new URL('./vendor/pdfmake/Roboto-Regular.ttf', import.meta.url).href,
  bold: new URL('./vendor/pdfmake/Roboto-Medium.ttf', import.meta.url).href,
};

const ink = '#17243a';
const muted = '#4c5c74';
const statusColor = { Passed: '#236244', Failed: '#8a3545', Enrolled: '#304892' };

function termTable({ label, title, target, academicCount, courses, notes }) {
  const heading = [label, title].filter(Boolean).join(' · ');
  const capacity = `${academicCount} academic ${academicCount === 1 ? 'course' : 'courses'} · Target ${target}`;
  const fullRow = (cell) => [{ ...cell, colSpan: 3 }, {}, {}];
  const rows = courses.map(({ code, name, status }) => [
    { text: code, bold: true }, name, { text: status, color: statusColor[status] ?? muted },
  ]);
  if (!rows.length) rows.push(fullRow({ text: 'No courses scheduled', color: muted }));
  for (const { title, body } of notes) {
    const stack = [{ text: `Note · ${title}`, bold: true }];
    if (body) stack.push({ text: body, color: muted, margin: [0, 3, 0, 0] });
    rows.push(fullRow({ stack, fillColor: '#f6f8fb' }));
  }
  return {
    margin: [0, 14, 0, 0],
    table: {
      widths: [78, '*', 72],
      headerRows: 2,
      keepWithHeaderRows: 1,
      body: [
        fullRow({
          stack: [{ text: heading, fontSize: 13, bold: true }, { text: capacity, fontSize: 9, color: muted }],
          fillColor: '#edf2fa',
        }),
        ['Course', 'Title', 'Status'].map((text) => ({ text, bold: true, fontSize: 9, color: muted })),
        ...rows,
      ],
    },
    layout: {
      vLineWidth: () => 0,
      hLineWidth: () => 0.5,
      hLineColor: () => '#dce4ef',
      paddingLeft: () => 8,
      paddingRight: () => 8,
      paddingTop: () => 5,
      paddingBottom: () => 5,
    },
  };
}

export async function downloadCoursePlan({ title, subtitle, degree, terms }) {
  await import('./vendor/pdfmake/pdfmake.min.js');
  const pdfMake = globalThis.pdfMake;
  pdfMake.addFonts({ Roboto: fonts });
  const content = [
    { text: 'COURSE PLAN', fontSize: 9, bold: true, color: '#304892', characterSpacing: 1 },
    { text: title, fontSize: 24, bold: true, margin: [0, 4, 0, 5] },
  ];
  if (subtitle) content.push({ text: subtitle, color: muted });
  if (degree.total) content.push({ text: `${degree.met} of ${degree.total} modeled requirements met (${degree.percent}%)`, margin: [0, 5, 0, 0] });
  if (terms.length) content.push(...terms.map(termTable));
  else content.push({ text: 'No courses or term notes yet.', margin: [0, 14, 0, 0] });

  const pdf = pdfMake.createPdf({
    info: { title, author: 'UW Flow Planner' },
    pageSize: 'LETTER',
    pageMargins: [44, 44, 44, 44],
    defaultStyle: { font: 'Roboto', fontSize: 10, color: ink },
    content,
    footer: (page, pages) => ({
      columns: [{ text: 'UW Flow Planner' }, { text: `${page} / ${pages}`, alignment: 'right' }],
      margin: [44, 14, 44, 0], fontSize: 9, color: muted,
    }),
  });
  const filename = title.replace(/[<>:"/\\|?*\p{Cc}]/gu, '-').trim().slice(0, 100) || 'course-plan';
  await pdf.download(`${filename}.pdf`);
}
