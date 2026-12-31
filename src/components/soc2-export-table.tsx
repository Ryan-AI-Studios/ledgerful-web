import type { ComponentProps } from "react";
import { withCode } from "@/components/inline-code";
import { ScrollableTable } from "@/components/scrollable-table";
import { soc2ExportLayout } from "@/lib/content/trust";

/** The file layout of the SOC 2-style export, shared by the compliance and security pages. */
export function Soc2ExportTable(
  props: Pick<ComponentProps<typeof ScrollableTable>, "variant" | "spacing">,
) {
  return (
    <ScrollableTable {...props} label="SOC 2-style export ZIP file layout, horizontally scrollable">
      <table className="trust-table" aria-label="SOC 2-style export ZIP file layout">
        <thead>
          <tr>
            <th scope="col">File</th>
            <th scope="col">Description</th>
          </tr>
        </thead>
        <tbody>
          {soc2ExportLayout.map((file) => (
            <tr key={file.filename}>
              <th scope="row">
                <code>{file.filename}</code>
              </th>
              <td>{withCode(file.description)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollableTable>
  );
}
