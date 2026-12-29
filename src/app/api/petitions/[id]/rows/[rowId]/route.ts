import { requirePetitionOwner } from "@/lib/auth";
import { deleteRow, listRows, writeAudit } from "@/lib/db/repository";
import { MIRRORED_TABLES, syncRecordMirrors } from "@/lib/records/mirrors";
import { DERIVED_TABLE_KEYS } from "@/lib/pipeline/rows";
import { guard, ok, unauthorized } from "@/lib/api/respond";

export async function DELETE(
  _request: Request,
  { params }: { params: { id: string; rowId: string } },
) {
  return guard(async () => {
    const auth = await requirePetitionOwner(params.id);

    if (!auth) {
      return unauthorized();
    }

    // Deleting a publication also removes its derived author/grant rows so
    // Tables 1-2 and 1-3 never reference a publication that no longer exists.
    const rows = await listRows(auth.db, params.id);
    const target = rows.find((row) => row.id === params.rowId);

    if (target?.tableKey === "publications") {
      const children = rows.filter(
        (row) =>
          (DERIVED_TABLE_KEYS as readonly string[]).includes(row.tableKey) &&
          row.values.pub_row_id === target.id,
      );

      for (const child of children) {
        await deleteRow(auth.db, child.id);
      }
    }

    await deleteRow(auth.db, params.rowId);

    if (target && MIRRORED_TABLES.has(target.tableKey)) {
      await syncRecordMirrors(auth.db, params.id);
    }

    await writeAudit(auth.db, {
      petitionId: params.id,
      actorId: auth.userId,
      action: "row.delete",
      detail: { rowId: params.rowId },
    });

    return ok({ id: params.rowId });
  });
}
