import React from "react";
import { Label, Button, Card, useApp } from "./ui";
import { useInventory } from "./useInventory";
import { matchSummary } from "./matching";
export function MatchSummary({ book }) {
  const { data, inventorySearch, open } = useApp();
  const shared = useInventory(inventorySearch, data, true, true);
  const text = React.useMemo(
    () => matchSummary(book, data.books, shared.rows),
    [book, data.books, shared.rows],
  );
  return (
    <Card compact gap={5} title="Book Matching">
      <Label style={{fontSize:13}}>{text}</Label>
      <Button compact tone="soft" onPress={() => open("Book Matching", { id: book.id })}>
        Manage Matching Books
      </Button>
    </Card>
  );
}
