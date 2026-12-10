# App-Wide Decision Colors

Decision colors are independent of the selected theme. Apply this policy to static markup and dynamically created buttons in every app screen and dialog.

| Action | Semantic Marker | Enabled Appearance |
| --- | --- | --- |
| Affirmative approval, acceptance, connection, save, apply, acknowledgment or confirmed commit | `data-confirm-action` | Green `#217a3d`, white text, border `#165a2c` |
| Decline, revoke, withdraw, disconnect, delete, remove or discard | `data-destructive-action` or existing `.danger` | Red `#a52c36`, white text, border `#7f1d28` |
| Linked sign-in Connect / Disconnect | Existing `data-linked-action="connect"` / `"disconnect"` | The same green / red policy |
| Disabled or unavailable decision | Actual `disabled` state, including an enclosing disabled fieldset | Existing muted theme fill and reduced opacity |

Choose the marker from what the action does, not from a runtime label match. A destructive confirmation's **Yes** button is red because it performs the removal. Destructive semantics take precedence if a button has conflicting markers.

Keep navigation, opening an editor, searching, previews, refresh/retry, ordinary Close/Cancel dismissals, Clear Filters, ordering controls and theme/default selections in their existing neutral styling. Do not recolor every `.primary` or `.secondary` button.

Use the centralized rules in `style.css`. Preserve button geometry, keyboard focus, disabled states, handlers, confirmations, access checks and privacy safeguards when adding a marker. Native `window.confirm` prompts are managed by the operating system or browser; this policy does not replace or restyle those prompts.

The existing confirmation-color browser test covers all built-in themes and a custom theme. Admin and lending browser regressions exercise the real dynamic controls. Add explicit semantics and focused coverage when introducing a new decision action.
