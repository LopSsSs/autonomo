-- 0018 · VERI*FACTU: facturas simplificadas (F2), rectificativas de simplificadas (R5) y rectificativas por sustitución (S).
-- Claves según el XSD oficial SuministroInformacion.xsd (ClaveTipoFacturaType, ClaveTipoRectificativaType,
-- DesgloseRectificacionType), copiado en tests/verifactu/xsd y validado por tests/verifactu/xsd.test.ts.
-- Límite de importe de la simplificada: art. 4 del RD 1619/2012 (400 € IVA incluido con carácter general; 3.000 € en las
-- actividades del art. 4.1.b): aquí solo se bloquea por encima de 3.000 € y la interfaz avisa por encima de 400 €.
-- Requiere 0009, 0010, 0014 y 0016 aplicadas. APLICADA en remoto el 05-12 con OK de David.

alter table public.documentos add column if not exists es_simplificada boolean not null default false;
alter table public.documentos add column if not exists tipo_rectificativa text not null default 'I';
do $$ begin
  alter table public.documentos add constraint documentos_tipo_rectificativa_chk check (tipo_rectificativa in ('S','I'));
exception when duplicate_object then null; end $$;

-- Sustitución exacta con comprobación: aborta toda la migración si el texto no aparece exactamente una vez.
create or replace function pg_temp.parchear(p_def text, p_viejo text, p_nuevo text, p_etiqueta text) returns text
language plpgsql as $$
declare v_n integer := (length(p_def) - length(replace(p_def, p_viejo, ''))) / length(p_viejo);
begin
  if v_n <> 1 then raise exception '0018 (%): se esperaba 1 coincidencia y hay %', p_etiqueta, v_n; end if;
  return replace(p_def, p_viejo, p_nuevo);
end $$;

do $$
declare v text;
begin
  /* ---- _emitir_core ---- */
  v := pg_get_functiondef('public._emitir_core(uuid)'::regprocedure);
  v := pg_temp.parchear(v, 'v_tipo_fac text;', 'v_tipo_fac text; v_simpl boolean;', 'declarar v_simpl');
  v := pg_temp.parchear(v,
    'if not found then raise exception ''Documento inexistente''; end if;',
    'if not found then raise exception ''Documento inexistente''; end if;
  -- Simplificada propia (F2) o rectificativa de una simplificada (R5).
  v_simpl := d.tipo in (''factura'',''rectificativa'') and (coalesce(d.es_simplificada, false)
             or (d.tipo = ''rectificativa'' and coalesce((select o.es_simplificada from public.documentos o where o.id = d.rectifica_a_id), false)));
', 'calcular v_simpl');
  v := pg_temp.parchear(v,
    'select * into d from public.documentos where id = p_doc;',
    'select * into d from public.documentos where id = p_doc;
  -- Tope de la simplificada sobre el importe IVA incluido (total + retención), ya con los totales recalculados.
  if v_simpl and d.tipo = ''factura'' and d.total + d.retencion_irpf > 3000 then
    raise exception ''Una factura simplificada no puede superar 3.000 € IVA incluido (art. 4 RD 1619/2012): emita una factura completa'';
  end if;', 'tope de la simplificada');
  v := pg_temp.parchear(v,
    'if d.tercero_id is null then raise',
    'if d.tercero_id is null and not v_simpl then raise', 'cliente opcional en simplificadas');
  v := pg_temp.parchear(v,
    'if nullif(trim(coalesce(r_nif, '''')), '''') is null then',
    'if nullif(trim(coalesce(r_nif, '''')), '''') is null and not v_simpl then', 'NIF opcional en simplificadas');
  v := pg_temp.parchear(v,
    'if r_pais = ''ES'' and length(',
    'if r_pais = ''ES'' and not (v_simpl and nullif(trim(coalesce(r_nif, '''')), '''') is null) and length(', 'NIF vacío en simplificadas');
  v := pg_temp.parchear(v,
    'v_tipo_fac := case d.tipo when ''rectificativa'' then ''R1'' else ''F1'' end;',
    'v_tipo_fac := case when d.tipo = ''rectificativa'' then (case when v_simpl then ''R5'' else ''R1'' end)
                      else (case when v_simpl then ''F2'' else ''F1'' end) end;', 'tipo de factura');
  execute v;

  /* ---- vf_lote_tomar: datos que necesita el XML (sin Destinatarios en F2/R5; ImporteRectificacion en S) ---- */
  v := pg_get_functiondef('public.vf_lote_tomar(text, uuid)'::regprocedure);
  v := pg_temp.parchear(v,
    '''motivo_rectificacion'', d.motivo_rectificacion,',
    '''motivo_rectificacion'', d.motivo_rectificacion, ''es_simplificada'', d.es_simplificada, ''tipo_rectificativa'', d.tipo_rectificativa,',
    'campos del documento');
  v := pg_temp.parchear(v,
    '''fecha'', to_char(o.fecha_emision, ''DD-MM-YYYY''))',
    '''fecha'', to_char(o.fecha_emision, ''DD-MM-YYYY''), ''base'', o.base_imponible, ''cuota'', o.cuota_iva, ''recargo'', o.recargo_eq)',
    'importes de la rectificada');
  execute v;

  /* ---- guardar_borrador_documento (0016): guarda los dos campos nuevos ---- */
  v := pg_get_functiondef('public.guardar_borrador_documento(uuid, uuid, jsonb, jsonb)'::regprocedure);
  v := pg_temp.parchear(v,
    'returning id into v_id;',
    'returning id into v_id;
    update public.documentos set es_simplificada = coalesce((p_doc->>''es_simplificada'')::boolean, false),
      tipo_rectificativa = coalesce(nullif(p_doc->>''tipo_rectificativa'', ''''), ''I'') where id = v_id;', 'alta de borrador');
  v := pg_temp.parchear(v,
    'motivo_rectificacion = nullif(p_doc->>''motivo_rectificacion'', '''')',
    'motivo_rectificacion = nullif(p_doc->>''motivo_rectificacion'', ''''),
      es_simplificada = coalesce((p_doc->>''es_simplificada'')::boolean, false),
      tipo_rectificativa = coalesce(nullif(p_doc->>''tipo_rectificativa'', ''''), ''I'')', 'edición de borrador');
  execute v;
end $$;
