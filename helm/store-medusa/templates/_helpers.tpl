{{/*
Store-specific resource name: "store-{uuid}" truncated to 63 characters.
Same naming convention as store-woocommerce for consistency.
*/}}
{{- define "store.fullname" -}}
{{- printf "store-%s" .Values.storeId | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Standard labels applied to every resource in the store namespace.
Matches the label schema used by store-woocommerce.
*/}}
{{- define "store.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
store-id: {{ .Values.storeId | quote }}
user-id: {{ .Values.userId | quote }}
{{- with .Values.commonLabels }}
{{ toYaml . }}
{{- end }}
{{- end }}

{{/*
Full store URL: store-{uuid}.{domain}
Same URL pattern as WooCommerce stores.
*/}}
{{- define "store.url" -}}
{{- printf "store-%s.%s" .Values.storeId .Values.global.domain }}
{{- end }}

{{/*
Store namespace: "store-{uuid}"
Same namespace pattern as WooCommerce stores.
*/}}
{{- define "store.namespace" -}}
{{- printf "store-%s" .Values.storeId }}
{{- end }}
