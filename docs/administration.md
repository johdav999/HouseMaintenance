# Household plans and administration

Sign in as the owner and open **Household → Plans and usage**. Claiming the household first keeps plan and account history private. Members, including editors, cannot open the administration API. Administration requires an owner browser session even if a phone belongs to the owner.

## Testing a subscription

The default **Local** setting enables all local workflows. **Test Free**, **Test Plus** and **Test Pro** change access for the entire installation after explicit confirmation. The prices below come from the [product concept](../compcept.md). No card information, payment service, background charge, email or paid subscription is involved.

| Test plan | Monthly example | Behavior |
| --- | --- | --- |
| Free | 0 SEK | Start a property, manage records, track maintenance and use local answers. New equipment extraction, document application and online ranking require Plus. The assistant stays local. |
| Plus | 79 SEK | Adds evidence processing, reviewed document changes and opt-in online tools when configured. |
| Pro | 149 SEK | Also allows additional properties, registering sensors and starting contractor requests. |

The web app and iPhone client hide restricted forms and show which simulated tier enables them. The server applies the same limits to direct API requests. Existing records stay readable. A plan change leaves existing sensors, service work, original documents and costs in place. Owners can still manually pause an existing connection or cancel a visit. These rules narrow what an account can start. They never increase the member’s assigned role. The simulator is for testing the tier boundaries and does not implement a commercial billing provider.

1. Choose **Decline payment** and try a paid plan. The attempt appears in history. Current access stays unchanged.
2. Select **Approve payment** and try again. A new paid period starts on the test date. A new paid tier replaces the previous one without proration.
3. **Cancel at period end** preserves access until the renewal day. **Resume subscription** reverses a pending cancellation.
4. **Advance to renewal** moves only the simulator’s date. An uncancelled period becomes due and uses Free access until a manual renewal succeeds. A cancelled period ends. A late renewal starts today, without charging for the gap. The real UTC date takes precedence when it passes the test date.
5. **Exit simulator** restores unrestricted local access and resets the simulated date. The last 100 changes are retained. **Download history** creates a JSON record marked as simulated.

Calendar periods keep the original day when possible. A January 31 subscription advances to the last day of February, then March 31. Maintenance dates, sensors and the dates used for financial planning never follow the simulated clock.

## Usage and activity

The owner can review the number of properties, equipment records, sensors, device tokens and members. The attachment count and storage meter use SQL aggregates and the actual document limits. **Refresh usage** loads changes made by another device. The last 50 successful account and device changes record the action, actor, affected member and time. They exclude passwords, bearer tokens and session identifiers.

## HTTP contract

`GET /api/administration` reads usage, recent account activity and the subscription. `POST /api/administration` accepts a JSON request of at most 2 KiB. For example, after a GET with revision 0 a test change can use the following shape.

```json
{
  "action": "select",
  "plan": "plus",
  "payment": "approve",
  "confirmed": true,
  "revision": 0,
  "requestId": "92701349-6482-4c99-ba6d-cba11a4374af"
}
```

Generate a fresh UUID for each intentional change. Reuse it only to retry the same submitted action. A repeated request returns the current subscription without a second event. A stale revision or conflicting UUID returns HTTP 409. Refresh before deciding whether to submit another change. The server derives all prices. Unknown fields and unconfirmed changes are rejected.

| Action | Additional fields |
| --- | --- |
| `select` | `plan` is `free`, `plus` or `pro`. Paid choices require `payment` of `approve` or `decline`. |
| `renew` | `payment` of `approve` or `decline` |
| `cancel`, `resume`, `advance`, `exit` | None |

State and activity are private SQL metadata. The shared workspace reports only the effective tier in `access.plan`. A backup can contain the test history and account display names. Store archives privately.
