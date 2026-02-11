{{/*
Store-specific resource name: "store-{uuid}" truncated to 63 characters.
Used as the base name for all resources in the store namespace.
*/}}
{{- define "store.fullname" -}}
{{- printf "store-%s" .Values.storeId | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Standard labels applied to every resource in the store namespace.
Includes Helm metadata, store identity, and common labels.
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
Selector labels for a specific component.
Usage: {{ include "store.selectorLabels" "wordpress" }}
Note: This takes a string argument (component name), not the template context.
*/}}
{{- define "store.selectorLabels" -}}
app: {{ . }}
{{- end }}

{{/*
MySQL hostname — the internal ClusterIP service name.
WordPress connects to MySQL via this DNS name.
*/}}
{{- define "store.mysqlHost" -}}
mysql-service
{{- end }}

{{/*
Full store URL: store-{uuid}.{domain}
Used in Ingress rules and WordPress configuration.
*/}}
{{- define "store.url" -}}
{{- printf "store-%s.%s" .Values.storeId .Values.global.domain }}
{{- end }}

{{/*
Store namespace: "store-{uuid}"
Matches the namespace created by --create-namespace during helm install.
*/}}
{{- define "store.namespace" -}}
{{- printf "store-%s" .Values.storeId }}
{{- end }}
