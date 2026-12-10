CREATE TABLE "macro_observations" (
	"series_id" text NOT NULL,
	"date" date NOT NULL,
	"value" numeric(20, 6) NOT NULL,
	"source" text DEFAULT 'fred' NOT NULL,
	CONSTRAINT "macro_observations_series_id_date_pk" PRIMARY KEY("series_id","date")
);
