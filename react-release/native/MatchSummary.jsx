import React from "react";
import { Label, Button, Card, useApp } from "./ui";
import { useInventory } from "./useInventory";
import {validLinks} from "./matching";
import {AutomaticMatchStatus} from "./AutomaticMatchStatus";
export function MatchSummary({ book }) {
  const { data, inventorySearch, open } = useApp();
  const shared = useInventory(inventorySearch, data, true, true);
  return (
    <Card compact gap={5} title="Book Matching">
      <AutomaticMatchStatus book={book} sharedRows={shared.rows}/>
      {!!validLinks(book).length&&<Label style={{fontSize:12}}>{validLinks(book).length} Personal {validLinks(book).length===1?"Link":"Links"}</Label>}
      <Button compact tone="soft" onPress={() => open("Book Matching", { id: book.id })}>
        Manage Matching Books
      </Button>
    </Card>
  );
}
