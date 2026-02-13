{{/*
Expand the name of the chart.
*/}}
{{- define "store.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
*/}}
{{- define "store.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "store.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "store.labels" -}}
helm.sh/chart: {{ include "store.chart" . }}
{{ include "store.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
store-id: {{ .Values.storeId | quote }}
user-id: {{ .Values.userId | quote }}
managed-by: provisioning-platform
{{- end }}

{{/*
Selector labels
*/}}
{{- define "store.selectorLabels" -}}
app.kubernetes.io/name: {{ include "store.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Store namespace
*/}}
{{- define "store.namespace" -}}
store-{{ .Values.storeId }}
{{- end }}

{{/*
Store URL (no protocol)
*/}}
{{- define "store.url" -}}
store-{{ .Values.storeId }}.{{ .Values.global.domain }}
{{- end }}

{{/*
PostgreSQL host
*/}}
{{- define "store.postgresqlHost" -}}
postgresql-service.{{ include "store.namespace" . }}.svc.cluster.local
{{- end }}

{{/*
Redis host
*/}}
{{- define "store.redisHost" -}}
redis-service.{{ include "store.namespace" . }}.svc.cluster.local
{{- end }}

{{/*
Medusa backend URL
*/}}
{{- define "store.medusaBackendUrl" -}}
{{- if .Values.ingress.tls.enabled -}}
https://{{ include "store.url" . }}
{{- else -}}
http://{{ include "store.url" . }}
{{- end -}}
{{- end }}

{{/*
Generate PostgreSQL password
*/}}
{{- define "store.postgresqlPassword" -}}
{{- if .Values.postgresql.password -}}
{{- .Values.postgresql.password -}}
{{- else -}}
{{- $secret := lookup "v1" "Secret" (include "store.namespace" .) "postgresql-credentials" -}}
{{- if $secret -}}
{{- index $secret.data "postgresql-password" | b64dec -}}
{{- else -}}
{{- randAlphaNum 32 -}}
{{- end -}}
{{- end -}}
{{- end }}

{{/*
Generate Medusa JWT secret
*/}}
{{- define "store.medusaJwtSecret" -}}
{{- if .Values.medusa.jwtSecret -}}
{{- .Values.medusa.jwtSecret -}}
{{- else -}}
{{- $secret := lookup "v1" "Secret" (include "store.namespace" .) "medusa-secrets" -}}
{{- if $secret -}}
{{- index $secret.data "jwt-secret" | b64dec -}}
{{- else -}}
{{- randAlphaNum 64 -}}
{{- end -}}
{{- end -}}
{{- end }}

{{/*
Generate Medusa cookie secret
*/}}
{{- define "store.medusaCookieSecret" -}}
{{- if .Values.medusa.cookieSecret -}}
{{- .Values.medusa.cookieSecret -}}
{{- else -}}
{{- $secret := lookup "v1" "Secret" (include "store.namespace" .) "medusa-secrets" -}}
{{- if $secret -}}
{{- index $secret.data "cookie-secret" | b64dec -}}
{{- else -}}
{{- randAlphaNum 64 -}}
{{- end -}}
{{- end -}}
{{- end }}

{{/*
Generate Medusa admin password
*/}}
{{- define "store.medusaAdminPassword" -}}
{{- if .Values.medusa.admin.password -}}
{{- .Values.medusa.admin.password -}}
{{- else -}}
{{- $secret := lookup "v1" "Secret" (include "store.namespace" .) "medusa-secrets" -}}
{{- if $secret -}}
{{- index $secret.data "admin-password" | b64dec -}}
{{- else -}}
{{- randAlphaNum 16 -}}
{{- end -}}
{{- end -}}
{{- end }}
