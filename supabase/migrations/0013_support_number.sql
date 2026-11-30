-- Platform support number, shown on the contact page and the floating button. Editable in admin settings.
update public.platform_settings
   set value = jsonb_set(value, '{supportWhatsapp}', '"201556495326"'::jsonb), updated_at = now()
 where key = 'platform' and coalesce(value ->> 'supportWhatsapp', '') = '';
