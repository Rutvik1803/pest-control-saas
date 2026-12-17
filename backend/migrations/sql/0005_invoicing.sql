-- Invoicing: a per-business invoice counter, and rules that keep payment data consistent.

-- Each business numbers its invoices 1, 2, 3, ... The counter is bumped inside the same transaction that
-- creates the invoice, and the row lock makes parallel requests take turns, so numbers never repeat and,
-- because a failed attempt rolls the counter back too, never skip.
ALTER TABLE businesses ADD COLUMN invoice_seq integer NOT NULL DEFAULT 0 CHECK (invoice_seq >= 0);

-- An invoice is paid exactly when it has both a payment time and a method.
ALTER TABLE invoices ADD CONSTRAINT invoices_paid_consistent
    CHECK ((status = 'paid') = (paid_at IS NOT NULL AND payment_method IS NOT NULL));
-- An unpaid invoice carries no payment details at all.
ALTER TABLE invoices ADD CONSTRAINT invoices_unpaid_has_no_payment
    CHECK (status = 'paid' OR (paid_at IS NULL AND payment_method IS NULL));
