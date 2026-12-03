
BEGIN;
CREATE SCHEMA IF NOT EXISTS merly_finance;
CREATE TABLE IF NOT EXISTS merly_finance.documents (
 id uuid PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('sale','expense')),
 business_date date NOT NULL, description text NOT NULL CHECK(length(description) BETWEEN 1 AND 250),
 category text NOT NULL, counterparty text NOT NULL DEFAULT '', channel text NOT NULL DEFAULT '',
 amount numeric(14,2) NOT NULL CHECK(amount > 0), cost numeric(14,2) NOT NULL DEFAULT 0 CHECK(cost >= 0),
 due_date date, reference text NOT NULL DEFAULT '', created_by text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(kind='sale' OR cost=0),
 CHECK(due_date IS NULL OR due_date >= business_date)
);
CREATE INDEX IF NOT EXISTS finance_documents_date ON merly_finance.documents(business_date,kind);
CREATE TABLE IF NOT EXISTS merly_finance.movements (
 id uuid PRIMARY KEY, document_id uuid REFERENCES merly_finance.documents(id),
 business_date date NOT NULL, kind text NOT NULL CHECK(kind IN ('receipt','payment','opening','transfer')),
 amount numeric(14,2) NOT NULL CHECK(amount > 0), account text NOT NULL CHECK(account IN ('Efectivo','Banco','Yape','Plin','Otros')),
 destination text CHECK(destination IN ('Efectivo','Banco','Yape','Plin','Otros')),
 reference text NOT NULL DEFAULT '', created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((kind IN ('receipt','payment')) = (document_id IS NOT NULL)),
 CHECK((kind='transfer' AND destination IS NOT NULL AND destination<>account) OR (kind<>'transfer' AND destination IS NULL))
);
CREATE INDEX IF NOT EXISTS finance_movements_date ON merly_finance.movements(business_date,kind);
CREATE INDEX IF NOT EXISTS finance_movements_document ON merly_finance.movements(document_id);
CREATE UNIQUE INDEX IF NOT EXISTS finance_one_opening ON merly_finance.movements(account) WHERE kind='opening';
CREATE OR REPLACE FUNCTION merly_finance.post_settlement(p_id uuid,p_document uuid,p_date date,p_amount numeric,p_account text,p_reference text,p_actor text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE d merly_finance.documents%ROWTYPE; existing merly_finance.movements%ROWTYPE; settled numeric;
BEGIN
 SELECT * INTO d FROM merly_finance.documents WHERE id=p_document FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'DOCUMENT_NOT_FOUND'; END IF;
 SELECT * INTO existing FROM merly_finance.movements WHERE id=p_id;
 IF FOUND THEN
   IF existing.document_id IS NOT DISTINCT FROM p_document AND existing.business_date=p_date AND existing.amount=p_amount AND existing.account=p_account AND existing.reference=p_reference AND existing.created_by=p_actor THEN RETURN p_id; END IF;
   RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
 END IF;
 SELECT coalesce(sum(amount),0) INTO settled FROM merly_finance.movements WHERE document_id=p_document;
 IF p_date<d.business_date OR p_amount<=0 OR p_amount+settled>d.amount THEN RAISE EXCEPTION 'INVALID_SETTLEMENT'; END IF;
 INSERT INTO merly_finance.movements(id,document_id,business_date,kind,amount,account,reference,created_by)
 VALUES(p_id,p_document,p_date,CASE WHEN d.kind='sale' THEN 'receipt' ELSE 'payment' END,p_amount,p_account,p_reference,p_actor);
 RETURN p_id;
END $$;
CREATE OR REPLACE VIEW merly_finance.open_documents AS
 SELECT d.*, d.amount-coalesce(p.settled,0) AS outstanding
 FROM merly_finance.documents d LEFT JOIN
 (SELECT document_id,sum(amount) AS settled FROM merly_finance.movements WHERE document_id IS NOT NULL GROUP BY document_id) p ON p.document_id=d.id;
COMMIT;
