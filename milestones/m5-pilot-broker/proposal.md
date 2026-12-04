# First live pilot deal: proposal

Status: **Working assumptions.** On 2026-12-04 Geo said to continue without asking for approvals, so Claude
adopted the proposals below and builds on them. Geo can change any of them later; each is listed in `decision-log.md`. Company names come from Geo
(2026-12-04); every amount, date, quantity and rule marked *proposed* was drafted by Claude from common
practice in physical diesel trading and is illustrative until Geo confirms it. No real email, message,
signature, payment or price is used.

## 1. DGT's role (Geo's answer)

DGT runs the network **and** acts as broker on this cargo. As broker it needs a written mandate
(CLAUDE.md "Business model"): payer, rate, calculation basis and earning event, kept in a record separate
from the cargo invoice and from membership fees. DGT never buys, sells or holds the cargo.

## 2. First cargo (Geo's answer, gaps proposed)

| Item | Value | Source |
|---|---|---|
| Intermediary | Ronifica (introduces the parties) | Geo |
| Seller | Santos | Geo |
| Buyer | Mr WHO | Geo |
| Terminal | Rotterdam | Geo |
| Route | Load at the Rotterdam terminal, discharge at Buenos Aires (assumed: Europe usually exports diesel to South America) | Geo + *assumed* |
| Product | Diesel EN 590, max sulfur 10 ppm (the usual Rotterdam/European road diesel grade) | *proposed* |
| Quantity | 25,000 t ± 5 % at seller's option | *proposed* (same as the demo case) |
| Delivery basis | CIF Buenos Aires (seller pays freight and insurance) | *assumed* |
| Laycan / delivery window | Load Rotterdam 1–5 April 2027; discharge Buenos Aires 20–30 April 2027 | *fictional* |
| Price | USD 745/t CIF Buenos Aires (fictional, for testing only) | *fictional* |
| Payment | Buyer pays 100 % by documentary letter of credit or bank transfer against documents | *proposed* |

### Delivery documents ("the usual papers"), *proposed*

1. Commercial invoice (seller)
2. Bill of lading, full set (ship's master)
3. Certificate of quality from an independent inspector at the load port (e.g. SGS, Intertek)
4. Certificate of quantity from the same inspector
5. Certificate of origin
6. Cargo manifest
7. Notice of readiness at the discharge port
8. Independent inspector's discharge (outturn) report at the discharge terminal: quantity and quality
9. Terminal receipt confirming the cargo was taken into tank

The buyer confirms delivery only when 8 and 9 are uploaded; a difference opens an exception as in milestone 3.

## 3. Fees, *proposed*

Geo's answer: Santos pays, 25 %, due 15 days after an event.

A broker commission in physical diesel is normally a fixed amount per tonne, paid by the seller out of
the cargo proceeds after the buyer has paid, under a fee protection agreement signed by the seller and
all intermediaries. Commonly quoted levels are about USD 1–3 per tonne for one broker and up to
USD 5–15 per tonne in total for a long chain (industry guides, 2025–2026, e.g.
https://nnrvtradepartners.com/how-to-protect-your-commission-in-a-petroleum-transaction-imfpa-explained-step-by-step-en590-jet-a1-sblc-lc-mt799-mt103/ ;
https://cedagrogh.com/cedagro-tools/commission-profit-suite.html). These are trade guides, not
primary sources; treat the range as indicative only.

25 % of the cargo value (about USD 4.4 million on a USD 17.75 million cargo) would be far outside that
range, so the proposal reads 25 % as **DGT's share of the commission**:

| Item | Proposed rule |
|---|---|
| Who pays | Santos (seller), from the cargo proceeds |
| Total commission | USD 2.00 per tonne actually delivered (accepted quantity) |
| Split | DGT 25 % = USD 0.50/t; Ronifica 75 % = USD 1.50/t |
| Example (25,000 t) | Total USD 50,000: DGT USD 12,500, Ronifica USD 37,500 |
| Earning event | Payment confirmed: Santos has received the buyer's full payment for the cargo |
| Due date | 15 calendar days after that event |
| Part payment | Commission earned pro rata on the amount received; rest earned when the balance arrives |
| Cargo not delivered or contract cancelled | No commission |
| Late fee | None in the pilot; a reminder is drafted for a person to send |
| Membership | USD 300 per company per month stays illustrative and is **not charged** during the first pilot cargo |
| Records | Cargo invoice (Santos → Mr WHO), DGT fee invoice (DGT → Santos) and Ronifica's fee are three separate records |

## 4. Authority matrix, *proposed*

Each action needs a named person with that permission at the right company. Nobody approves their own
admission or their own payment.

| Action | Who may do it | Who checks / sees it |
|---|---|---|
| Approve a new company | DGT operator, after admission evidence and a (simulated) sanctions check | A second DGT approver (four-eyes) is proposed but **not built yet** |
| Invite companies to quote | Buyer's trader (Mr WHO) | DGT as broker may suggest suppliers |
| Submit or revise an offer | Seller's trader (Santos) | Only the buyer and DGT see it |
| Select the offer | Buyer's trader (Mr WHO) only | DGT and Ronifica cannot select |
| Sign the sale contract | Buyer's and seller's named authorized signatories | DGT and Ronifica do not sign the sale contract |
| Sign the fee agreement | Santos, DGT and Ronifica | Shown on the dossier, separate from the sale contract |
| Record loading and discharge documents | Seller (Santos) uploads | Buyer and DGT review |
| Confirm delivery | Buyer (Mr WHO), against the discharge report and terminal receipt | Difference → exception for the DGT operator |
| Issue the cargo invoice | Seller finance (Santos) | Buyer |
| Confirm cargo payment | Seller finance (Santos), against bank evidence | DGT operator checks before closure |
| Issue DGT's fee invoice | DGT finance (operator in the pilot) | Santos finance |
| Confirm fee payment | DGT finance (operator in the pilot) | Ronifica sees only its own fee |
| Change bank details | Nobody alone: company admin + DGT operator call-back check (**not built yet**: no bank details are stored) | JARVIS may never do it |
| Close the case | DGT operator: both signatures, delivery confirmed, cargo balance 0, no open exception | Fee status shown but does not block closure |
| Ronifica | Sees the introduction and its own fee record only | No prices, offers or documents |

## 5. Channels (Geo's answer)

- JARVIS mailbox: Geo's "ilpi" mailbox, **exact address to confirm**. Stays in the local preview outbox until Geo authorizes live sending.
- WhatsApp: yes, later. Telegram: yes, later. Live market prices: yes, later. Geo states DGT holds the rights.
- Each needs a provider account and keys at build time (WhatsApp Business Platform, a Telegram bot, a licensed price feed such as ICE Low Sulphur Gasoil). Kept for a later channels milestone.

## 6. Build plan (after Geo's yes)

| Step | What | Branch |
|---|---|---|
| P1 | Pilot seed data: Ronifica, Santos, Mr WHO as companies and people; one case for the first cargo with the agreed route, product and document checklist. Kept apart from demo case DGT-2027-027. | built in milestone 5, branch `pilot-broker` |
| P2 | Broker mode: brokerage mandate record (payer, rate, basis, split, earning event, due date), fee protection agreement, DGT fee invoice and fee receipt, Ronifica's restricted view, authority matrix enforced on the server. | built in milestone 5, branch `pilot-broker` |
| P3 | Channels milestone: real mailbox for JARVIS, WhatsApp, Telegram, market reference feed. Each switched on only with Geo's written go-ahead. | later |

## Assumptions Geo can still change

1. 25 % is DGT's share of a USD 2.00/t seller-paid commission (not 25 % of the cargo value).
2. The cargo loads at Rotterdam and discharges at Buenos Aires, CIF Buenos Aires.
3. JARVIS mailbox: configured as a setting (`JARVIS_MAILBOX`), left blank until Geo gives the exact "ilpi" address. Sending stays simulated.
4. Quantity 25,000 t ± 5 %; price USD 745/t; dates April 2027. All fictional until the parties agree real terms.
