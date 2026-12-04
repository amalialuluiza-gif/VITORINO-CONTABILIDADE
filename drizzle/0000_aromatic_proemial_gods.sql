CREATE TABLE "auditoria" (
	"id" text PRIMARY KEY NOT NULL,
	"entidade" text NOT NULL,
	"entidade_id" text NOT NULL,
	"acao" text NOT NULL,
	"resumo" text NOT NULL,
	"autor_uid" text NOT NULL,
	"autor_nome" text NOT NULL,
	"member_uids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clientes" (
	"id" text PRIMARY KEY NOT NULL,
	"razao_social" text NOT NULL,
	"cnpj" text NOT NULL,
	"regime" text DEFAULT 'indefinido' NOT NULL,
	"tem_empregados" boolean DEFAULT false NOT NULL,
	"tem_pro_labore" boolean DEFAULT true NOT NULL,
	"entrega_efd_reinf" boolean DEFAULT false NOT NULL,
	"obriga_ecd" boolean DEFAULT false NOT NULL,
	"declara_dms" boolean DEFAULT false NOT NULL,
	"declara_sped_icms" boolean DEFAULT false NOT NULL,
	"responsavel_id" text NOT NULL,
	"responsavel_nome" text NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"observacoes" text DEFAULT '' NOT NULL,
	"member_uids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feriados" (
	"id" text PRIMARY KEY NOT NULL,
	"data" text NOT NULL,
	"nome" text NOT NULL,
	"esfera" text DEFAULT 'nacional' NOT NULL,
	"recorrente_anual" boolean DEFAULT false NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"member_uids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "members" (
	"uid" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"nome" text NOT NULL,
	"papel" text DEFAULT 'colaborador' NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"admin_uids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "members_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "obrigacao_documento_arquivos" (
	"documento_id" text PRIMARY KEY NOT NULL,
	"obrigacao_id" text NOT NULL,
	"conteudo_base64" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "obrigacao_documentos" (
	"id" text PRIMARY KEY NOT NULL,
	"obrigacao_id" text NOT NULL,
	"cliente_id" text NOT NULL,
	"cliente_nome" text NOT NULL,
	"cliente_cnpj" text NOT NULL,
	"competencia" text NOT NULL,
	"categoria_aba" text DEFAULT 'outras' NOT NULL,
	"nome_arquivo" text NOT NULL,
	"extensao" text NOT NULL,
	"mime_type" text NOT NULL,
	"tamanho_bytes" integer NOT NULL,
	"total_partes" integer DEFAULT 1 NOT NULL,
	"enviado_por_uid" text NOT NULL,
	"enviado_por_nome" text NOT NULL,
	"enviado_em_iso" text NOT NULL,
	"member_uids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "obrigacoes" (
	"id" text PRIMARY KEY NOT NULL,
	"cliente_id" text NOT NULL,
	"cliente_nome" text NOT NULL,
	"cliente_cnpj" text NOT NULL,
	"regime" text NOT NULL,
	"competencia" text NOT NULL,
	"tipo" text DEFAULT 'recorrente' NOT NULL,
	"codigo_regra" text NOT NULL,
	"nome" text NOT NULL,
	"categoria_aba" text DEFAULT 'outras' NOT NULL,
	"vencimento_original" text NOT NULL,
	"vencimento_atual" text NOT NULL,
	"vencimento_editado_manual" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"data_envio" text DEFAULT '' NOT NULL,
	"recibo" text DEFAULT '' NOT NULL,
	"observacao" text DEFAULT '' NOT NULL,
	"responsavel_id" text NOT NULL,
	"responsavel_nome" text NOT NULL,
	"criado_por_uid" text DEFAULT '' NOT NULL,
	"criado_por_nome" text DEFAULT '' NOT NULL,
	"criado_em_iso" text DEFAULT '' NOT NULL,
	"concluido_por_uid" text DEFAULT '' NOT NULL,
	"concluido_por_nome" text DEFAULT '' NOT NULL,
	"data_conclusao" text DEFAULT '' NOT NULL,
	"alterado_por_uid" text NOT NULL,
	"alterado_por_nome" text NOT NULL,
	"alterado_em_iso" text DEFAULT '' NOT NULL,
	"member_uids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "office_invites" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"nome" text NOT NULL,
	"papel" text DEFAULT 'colaborador' NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"admin_uids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "office_invites_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "regras_obrigacoes" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"categoria" text NOT NULL,
	"periodicidade" text NOT NULL,
	"regimes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"criterios_perfil" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tipo_dia" text NOT NULL,
	"dia_referencia" integer DEFAULT 0 NOT NULL,
	"meses_offset" integer DEFAULT 1 NOT NULL,
	"mes_fixo_entrega" integer DEFAULT 0 NOT NULL,
	"ajuste_dia_nao_util" text DEFAULT 'antecipa' NOT NULL,
	"base_legal" text DEFAULT '' NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"member_uids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "regras_obrigacoes_codigo_unique" UNIQUE("codigo")
);
--> statement-breakpoint
CREATE TABLE "staff_directory" (
	"uid" text PRIMARY KEY NOT NULL,
	"nome" text NOT NULL,
	"papel" text DEFAULT 'colaborador' NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"member_uids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "obrigacao_documento_arquivos" ADD CONSTRAINT "obrigacao_documento_arquivos_documento_id_obrigacao_documentos_id_fk" FOREIGN KEY ("documento_id") REFERENCES "public"."obrigacao_documentos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obrigacao_documento_arquivos" ADD CONSTRAINT "obrigacao_documento_arquivos_obrigacao_id_obrigacoes_id_fk" FOREIGN KEY ("obrigacao_id") REFERENCES "public"."obrigacoes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obrigacao_documentos" ADD CONSTRAINT "obrigacao_documentos_obrigacao_id_obrigacoes_id_fk" FOREIGN KEY ("obrigacao_id") REFERENCES "public"."obrigacoes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obrigacao_documentos" ADD CONSTRAINT "obrigacao_documentos_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obrigacoes" ADD CONSTRAINT "obrigacoes_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;