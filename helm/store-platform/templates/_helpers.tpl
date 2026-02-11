{{/*
Chart name, truncated to 63 characters (K8s label value limit).
*/}}
{{- define "platform.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Fully qualified resource name.
Uses release name to avoid collisions when multiple releases exist.
*/}}
{{- define "platform.fullname" -}}
{{- $name := default .Chart.Name .Values.fullnameOverride }}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s" .Release.Name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}

{{/*
Chart label: chart name + version, safe for use as a label value.
The '+' in SemVer is not allowed in label values, so we replace it with '_'.
*/}}
{{- define "platform.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Standard labels applied to every resource for identification and management.
*/}}
{{- define "platform.labels" -}}
helm.sh/chart: {{ include "platform.chart" . }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{ include "platform.selectorLabels" . }}
{{- end }}

{{/*
Selector labels used in Deployment selectors and Service selectors.
These must be immutable after creation (K8s does not allow changing selectors).
*/}}
{{- define "platform.selectorLabels" -}}
app.kubernetes.io/name: {{ include "platform.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
ServiceAccount name — returns the configured name if serviceAccount.create is true,
otherwise falls back to "default" (the built-in K8s ServiceAccount).
*/}}
{{- define "platform.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "platform.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Full API hostname: api.{global.domain}
*/}}
{{- define "platform.apiHost" -}}
{{- printf "%s.%s" .Values.ingress.hosts.api .Values.global.domain }}
{{- end }}

{{/*
Full Dashboard hostname: platform.{global.domain}
*/}}
{{- define "platform.dashboardHost" -}}
{{- printf "%s.%s" .Values.ingress.hosts.platform .Values.global.domain }}
{{- end }}
