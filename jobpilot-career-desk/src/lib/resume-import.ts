import { backendApi } from "./jobpilot-service.ts";
import { parseResumeText } from "./resume-parse.ts";
export { parseResumeText, sectionKey } from "./resume-parse.ts";

export async function readResume(file: File) {
  const type = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  if (!["txt", "pdf", "docx"].includes(type) || !file.size || file.size > 5 * 1024 * 1024) {
    throw new Error("Choose a nonempty PDF, DOCX or TXT file up to 5 MB.");
  }
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(typeof reader.result === "string" ? reader.result.split(",")[1] ?? "" : ""));
    reader.addEventListener("error", () => reject(new Error("Could not open the file.")));
    reader.readAsDataURL(file);
  });
  const result = await backendApi.importResume(type, data);
  if (!result.ok) throw new Error(result.message);
  return parseResumeText(result.data, file.name);
}
