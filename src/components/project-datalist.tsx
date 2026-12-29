import { listProjects } from "@/server/prints";
import { PROJECT_LIST_ID } from "@/server/stock/print-project";

/**
 * The suggestions of the project inputs. A page renders it once, however many inputs it has, so the id is not repeated;
 * nothing is rendered while no print has a project.
 */
export function ProjectDatalist() {
  const projects = listProjects();
  if (projects.length === 0) return null;
  return (
    <datalist id={PROJECT_LIST_ID}>
      {projects.map((p) => (
        <option key={p} value={p} />
      ))}
    </datalist>
  );
}
