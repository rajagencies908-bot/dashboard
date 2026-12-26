-- RAJ Agencies: install once in Supabase SQL Editor, before publishing the HTML files.
-- No existing table rows, upload functions, or role settings are changed.
BEGIN;

-- The ZIP contains the Daily Sales upload field mapping but not the original
-- Daily Sales table DDL. Identify the one FINAL table with those exact fields.
-- If there are multiple possible sources, stop rather than reading the wrong data.
DO $install$
DECLARE source_names text[]; source_name text;
BEGIN
  SELECT array_agg(format('%I.%I',t.table_schema,t.table_name) ORDER BY t.table_name)
  INTO source_names
  FROM information_schema.tables t
  WHERE t.table_schema='public' AND t.table_type='BASE TABLE'
    AND t.table_name NOT LIKE '%stage%' AND t.table_name NOT LIKE '%staging%'
    AND t.table_name NOT LIKE '%upload%' AND t.table_name NOT LIKE '%backup%'
    AND NOT EXISTS (
      SELECT 1 FROM unnest(ARRAY['doc_date','item_code','description','main_group','item_group','quantity','amount','taxable','customer_code','division','sm','order_type']) AS required(col)
      WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c
        WHERE c.table_schema=t.table_schema AND c.table_name=t.table_name AND c.column_name=required.col)
    );
  IF coalesce(cardinality(source_names),0)<>1 THEN
    RAISE EXCEPTION 'Fast Moving installation stopped: expected exactly one final Daily Sales table. Candidates: %. Contact support with this error; nothing has been changed.',coalesce(array_to_string(source_names,', '),'none');
  END IF;
  source_name:=source_names[1];
  EXECUTE format('CREATE OR REPLACE VIEW public.raj_fast_moving_source_v1 AS SELECT doc_date::date AS doc_date, item_code::text AS item_code, description::text AS description, main_group::text AS main_group, item_group::text AS item_group, quantity::numeric AS quantity, amount::numeric AS amount FROM %s',source_name);
  RAISE NOTICE 'Fast Moving daily sales source: %',source_name;
END
$install$;

-- Never expose the underlying view to the website roles.
REVOKE ALL ON public.raj_fast_moving_source_v1 FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.raj_fast_moving_admin_v1(
    p_session_token text, p_device_id text,
    p_date_from date DEFAULT NULL, p_date_to date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public
AS $function$
DECLARE
  session_info jsonb;
  first_date date; last_date date; from_date date; to_date date;
  report_days integer; result_rows jsonb;
BEGIN
  -- Validate the app's actual server-side session, not the browser's role.
  IF coalesce(p_session_token,'')='' OR coalesce(p_device_id,'')='' THEN
    RAISE EXCEPTION 'Admin login required' USING ERRCODE='42501';
  END IF;
  SELECT to_jsonb(public.raj_app_validate_session(p_session_token,p_device_id)) INTO session_info;
  IF coalesce(session_info->>'success','false') <> 'true'
    OR lower(trim(coalesce(session_info->'user'->>'role',''))) <> 'admin' THEN
    RAISE EXCEPTION 'Admin login required' USING ERRCODE='42501';
  END IF;
  IF p_date_from IS NOT NULL AND p_date_to IS NOT NULL AND p_date_from>p_date_to THEN
    RAISE EXCEPTION 'From Date must be on or before To Date';
  END IF;
  SELECT min(doc_date),max(doc_date) INTO first_date,last_date FROM public.raj_fast_moving_source_v1;
  IF first_date IS NULL THEN
    RETURN jsonb_build_object('data_from',null,'data_to',null,'from',null,'to',null,'days',0,'rows','[]'::jsonb);
  END IF;
  from_date:=greatest(first_date,coalesce(p_date_from,first_date));
  to_date:=least(last_date,coalesce(p_date_to,last_date));
  report_days:=greatest(0,to_date-from_date+1);
  SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.company,g.item_code),'[]'::jsonb)
  INTO result_rows FROM (
    SELECT trim(item_code) AS item_code,
      coalesce(nullif(trim(main_group),''),'Unassigned') AS company,
      coalesce(max(nullif(trim(item_group),'')),'') AS item_group,
      coalesce(max(nullif(trim(description),'')),'') AS description,
      coalesce(sum(quantity),0) AS qty,
      coalesce(sum(amount),0) AS amount
    FROM public.raj_fast_moving_source_v1
    WHERE report_days>0 AND doc_date BETWEEN from_date AND to_date
      AND nullif(trim(item_code),'') IS NOT NULL
    GROUP BY trim(item_code),coalesce(nullif(trim(main_group),''),'Unassigned')
  ) g;
  RETURN jsonb_build_object('data_from',first_date,'data_to',last_date,
    'from',from_date,'to',to_date,'days',report_days,'rows',result_rows);
END
$function$;
REVOKE ALL ON FUNCTION public.raj_fast_moving_admin_v1(text,text,date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.raj_fast_moving_admin_v1(text,text,date,date) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
