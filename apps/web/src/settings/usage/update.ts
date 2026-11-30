/**
 * UPDATE and INIT for Settings → API usage & spending. Pure; it asks for nothing.
 */
import { Option } from "effect";
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { Message, type Model } from "./model";

type Return = Update.Return<Model, Message>;

export const init = (): Model => ({ ledger: Option.none(), month: Option.none() });

/** The month shown: the one picked, or this one. */
export const shownMonth = (model: Model, currentMonth: string) => Option.getOrElse(model.month, () => currentMonth);

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    ChangedLedger: ({ ledger }) => ({ model: modifyFields(model, { ledger: () => Option.some(ledger) }) }),
    // Picking this month again goes back to following the calendar.
    ChoseMonth: ({ month }) => ({
      model: modifyFields(model, { month: () => (Option.exists(model.ledger, (l) => l.currentMonth === month) ? Option.none() : Option.some(month)) }),
    }),
  });
