'use strict';

// Warm only the public packages and fonts. Actual resumes always compile offline.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { preamble } = require('../jobpilot-career-desk/src/lib/resume-format.ts');

const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'jobpilot-tex-setup-'));
try {
  for (const size of ['10', '11', '12']) {
    const sample = preamble('', 'letter', size) + String.raw`
\begin{center}{\Huge \textbf{Example}}\\
\small City $|$ \href{https://example.test}{Example}
\end{center}
\section{Experience}
\resumeSubHeadingListStart
\resumeSubheading{Engineer}{Dates}{Company}{City}
\resumeItemListStart
\resumeItem{A \textbf{sample} item.}
\resumeItemListEnd
\resumeProjectHeading{\textbf{Project} $|$ \emph{Tools}}
\resumeItemListStart
\resumeItem{Sample}
\resumeItemListEnd
\resumeSubHeadingListEnd
\resumeSkillList{\textbf{Languages:} Java}
\resumeItemListStart
\resumeItem{Example}
\resumeItemListEnd
\end{document}
`;
    fs.writeFileSync(path.join(cwd, 'sample.tex'), sample);
    const result = spawnSync(process.env.JOBPILOT_TECTONIC || 'tectonic',
      ['-X', 'compile', '--untrusted', '--reruns', '0', 'sample.tex'],
      { cwd, stdio: 'inherit', windowsHide: true, timeout: 120000 });
    if (result.status !== 0) {
      console.error(result.error?.message || 'Unable to cache the LaTeX packages.');
      process.exitCode = 1;
      break;
    }
  }
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}
