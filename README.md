# JobPilot

JobPilot is a local job-search assistant for technical roles in Bangalore with posted pay above ₹15 LPA. It imports your resume, prepares one-page PDFs and tracks applications. You review the details and submit each application yourself.

After cloning this repository, [install the dependencies and build the app](#build-and-test). Open [Start-JobPilot.cmd](Start-JobPilot.cmd) on Windows or run `npm start` from the project root. Keep the console open and use [the local app](http://127.0.0.1:8765/) in the same browser each time. Press Ctrl+C in the console to stop. JobPilot serves the built React app in `jobpilot-career-desk/dist` and listens only on loopback.

## Import your resume

1. On **Overview** or **Profile**, choose **Upload Resume**. Use a text-based PDF, DOCX or UTF-8 text file up to 5 MB. Scans need OCR first. The importer accepts up to 20 PDF pages and 80,000 characters.
2. Upload a **LaTeX template** beside it or choose **Paste LaTeX code**. This is optional. Use a complete document up to 120,000 characters. You can edit the saved original in **Resume studio**.
3. Review the extracted fields. Import saves the profile automatically and replaces earlier profile details. **Undo import** restores the previous profile while the import panel is open. **View all extracted text** shows the source text, including anything that did not map cleanly to a field. Use **Save locally** after manual corrections.

Extraction uses local rules. Multiple columns, custom headings, unusual bullets and incomplete dates can affect parsing. Only include facts you want to share. The original file is processed locally in memory. Browser localStorage holds the extracted text, structured fields, original LaTeX, jobs and tracker under `jobpilot.private-workspace.v2`. This storage is unencrypted and tied to the browser and origin. Clearing site data removes saved work.

## Find roles and prepare a PDF

JobPilot starts discovery after resume import or when you open **Discover jobs**. It uses fixed technical searches without asking for job preferences. Your profile and resume stay out of search requests.

- **LinkedIn, Naukri, Indeed, Weekday and Wellfound** are included by default through [Broadsheet's public daily job data](https://github.com/YellowFoxH4XOR/job-board). No key, portal login or subscription is required. JobPilot reads the public edition once for all five sources and checks for updates every 12 hours while running. The download can be several MB. JobPilot keeps the filtered results in memory, skips editions older than three days and excludes expired postings and those over 90 days old.
- A partial feed covers only the listings available to the collector. Portal counts show Bangalore technical postings checked before the pay and experience filters. Only structured annual INR pay with both bounds is used from these feeds. This avoids accidentally using pay from a related job. Check the original posting for current status, pay and eligibility. Cash compensation for a fresher can differ from a range that includes equity.
- Every hour while open, JobPilot checks Sarvam’s [Ashby board](https://developers.ashbyhq.com/docs/public-job-posting-api) and the [Greenhouse boards](https://docs.greenhouse.io/job-board.html) for HackerRank, Okta, Rubrik, Stripe and Twilio.
- Every six hours it reads public [Cutshort Bangalore listings](https://cutshort.io/jobs/startup-jobs-in-bangalore-bengaluru) across eight categories. It combines listings by ID, looks back 90 days and checks displayed annual salary ranges. When the search data crosses the pay cutoff it also verifies the job page’s salary, location and expiration.
- **Extra searches with SearchApi** in **Discover jobs** enables optional [LinkedIn search](https://www.searchapi.io/docs/linkedin-jobs-api), [Naukri search](https://www.searchapi.io/docs/naukri-jobs-api) and [Indeed search](https://www.searchapi.io/docs/indeed-jobs-api) through SearchApi. Enter a SearchApi key in the local app and choose **Connect and search**. The server only keeps this key in memory until you disconnect or stop JobPilot. For startup configuration the server also accepts the `JOBPILOT_SEARCHAPI_KEY` environment variable. Disconnecting does not remove an environment variable.
- The connector requests the first page from each portal for a rotating technical search and checks up to two [LinkedIn job details](https://www.searchapi.io/docs/linkedin-job-details-api) when search results lack pay. This can use up to five provider requests per six-hour refresh, including the initial connection. Your provider plan may charge for them. Refreshing during the cache interval reuses existing results. No paid provider is queried without a key.

Results cover the available feeds and search pages only. An unavailable source does not block other feeds. Check the feed counts and errors in **Discover jobs**. External job boards can include listings outside JobPilot's filters.

**Bangalore only** applies to discovery, manual entries, URL imports and application preparation. The posting must explicitly list Bangalore or Bengaluru as its only location. Bangalore-based hybrid roles qualify. Remote, multi-city, country-only and unknown locations are excluded. The city on your resume stays separate. Older tracker records outside Bangalore remain available as history.

**Matches** uses technical title patterns and requires a clear annual minimum strictly above ₹15 lakh. A range starting at ₹15 lakh, estimates and missing pay do not qualify. Converted salaries use the bundled exchange rates and uncertainty band. The list can be empty when employers omit salary details. Other Bangalore postings can be imported via a public HTTPS URL or entered manually. An explicit manual review of unclear pay never qualifies a job for automatic preparation or autofill.

**Open to freshers** marks roles with a zero-year minimum or explicit graduate or fresher eligibility. Before you add work history, JobPilot prioritizes these openings. **Check experience** separates roles that still need verification. **More experience** groups roles that exceed the experience shown on your profile. Neither review list triggers automatic PDF preparation or autofill. JobPilot uses your stated duration or estimates it from dated work and internships, counting overlapping months once. It compares experience ranges with the job description where available.

Open **Prepare application** to create a tailored draft using facts from your profile. JobPilot keeps project descriptions with their headings and separates leadership and research from technical skills. When an older import is opened, it corrects affected fields only if they still match the old extraction.

### LaTeX templates

For templates that define `\resumeSubheading`, `\resumeProjectHeading` and `\resumeItem`, generated drafts use local Tectonic with fixed versions of these commands. This supports two-column entries for dates and locations, section rules, grouped skills, bullet lists and linked project headings. The draft follows recognized headings and their order, page size, font size and supported margin adjustments. It can reuse matching project and portfolio links when the template contains the same name and email as the profile. Uploaded macro bodies and arbitrary package instructions are never run. Unsupported formatting can differ from the original.

For a new installation, put Tectonic on the PATH or set `JOBPILOT_TECTONIC` to the executable path. From the project root, run `npm run setup:latex` once with internet access. It compiles synthetic examples to cache packages and fonts. Actual drafts compile with cached resources only. If those resources are missing, JobPilot reports the problem and blocks the download. To include the native PDF test in the test suite, set `$env:JOBPILOT_TEST_TEX='1'` before running the tests.

Other templates and raw original-source previews use the built-in LaTeX subset with section order, recognized titles, paper size, font size, header alignment and basic geometry margins. For custom resume commands use **Generate tailored draft** in Resume studio or prepare the PDF in Application workspace.

If the PDF is too long, JobPilot retries with optional items omitted. Check the omissions and edit the draft in **Resume studio** as needed. Each change invalidates the previous PDF. Download and autofill require a verified count of exactly one page. If the content still does not fit, shorten it in Resume studio. JobPilot never cuts off extra pages. The built-in renderer uses Chrome or Edge locally, with a limited text fallback. Set `JOBPILOT_PRINT=text` to use that fallback directly. Page counts use pdf-lib, pdfinfo or qpdf.

## Fill a form and submit it yourself

1. Check the PDF and employer address in **Application workspace**. A board link may lead to a listing first. For assisted filling, use the exact public HTTPS address of the employer form. If it changes, update the destination and review the new PDF.
2. For optional autofill, go to `chrome://extensions` or `edge://extensions`, enable Developer mode, choose **Load unpacked** and select the [extension folder](extension). If you already loaded it, reload the extension. Refresh JobPilot at port 8765.
3. Confirm the PDF and destination, choose **Prepare autofill**, then **Open posting**. The helper keeps the application details and PDF in browser session memory with a 15-minute validity period. Click its toolbar icon on the form. Check the exact URL and fields. Choose whether to attach the PDF and confirm **Fill reviewed fields**. A site can receive data immediately when fields change or the file is attached.
4. Check the employer form. Complete any remaining questions, login, verification or unsupported attachments yourself. Only an unambiguous, visible resume or CV input accepting PDFs can be filled. The helper leaves existing values alone. It never clicks Submit, Next or Apply.
5. **You press Submit on the employer site.** After the employer confirms receipt, mark it applied in **Progress tracker**. Opening a posting, downloading a PDF or filling fields never counts as applying.

## Build and test

Use Node 22.18+ with native TypeScript support and Bun. For a clean install with registry access, run these commands from the project root in PowerShell.

```powershell
npm.cmd ci --ignore-scripts
Set-Location .\jobpilot-career-desk
bun install --frozen-lockfile --ignore-scripts
bun --no-install run typecheck
bun --no-install run lint
bun --no-install run build
bun --no-install run test
Set-Location ..
npm.cmd test
```

The tests use synthetic resumes, mocked public listings and local browser forms. Chrome or Edge is needed for browser checks. The server validates local request origins and bounds upload sizes. PDF and DOCX parsing uses a time-limited worker. No live application is submitted by the tests.
