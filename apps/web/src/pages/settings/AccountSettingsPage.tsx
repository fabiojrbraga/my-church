import { useState } from 'react'
import axios from 'axios'
import { z } from 'zod'
import { useForm, type UseFormRegisterReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Eye, EyeOff, KeyRound, ShieldCheck, UserCheck } from 'lucide-react'
import { labels } from '@my-church/shared'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth.store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const changePasswordFormSchema = z
  .object({
    currentPassword: z.string().min(1, 'Informe a senha atual'),
    newPassword: z
      .string()
      .min(8, 'A nova senha deve ter pelo menos 8 caracteres')
      .max(128, 'Use no máximo 128 caracteres'),
    confirmNewPassword: z.string().min(1, 'Confirme a nova senha'),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'As senhas não coincidem',
    path: ['confirmNewPassword'],
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'A nova senha deve ser diferente da senha atual',
    path: ['newPassword'],
  })

type ChangePasswordFormValues = z.infer<typeof changePasswordFormSchema>

interface ChangePasswordResponse {
  message: string
  accessToken: string
  refreshToken: string
}

interface PasswordFieldProps {
  id: string
  label: string
  autoComplete: string
  placeholder?: string
  error?: string
  registration: UseFormRegisterReturn
}

function PasswordField({
  id,
  label,
  autoComplete,
  placeholder,
  error,
  registration,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          placeholder={placeholder}
          error={!!error}
          className="pr-11"
          {...registration}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? `Ocultar ${label.toLowerCase()}` : `Mostrar ${label.toLowerCase()}`}
          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted-foreground transition-colors hover:text-foreground"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}

function getErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    return error.response?.data?.message ?? 'Não foi possível alterar a senha.'
  }
  return 'Não foi possível alterar a senha.'
}

export function AccountSettingsPage() {
  const user = useAuthStore((s) => s.user)
  const setAuth = useAuthStore((s) => s.setAuth)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  )

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    },
  })

  const mutation = useMutation({
    mutationFn: (values: ChangePasswordFormValues) =>
      api
        .post<ChangePasswordResponse>('/auth/change-password', {
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
        })
        .then((response) => response.data),
    onSuccess: (data) => {
      if (user) {
        setAuth(data.accessToken, data.refreshToken, user)
      }
      reset()
      setFeedback({
        type: 'success',
        message: 'Senha alterada com sucesso. Outras sessões ativas foram encerradas.',
      })
    },
    onError: (error) => {
      setFeedback({ type: 'error', message: getErrorMessage(error) })
    },
  })

  const roleLabel = user?.role
    ? labels.papelUsuario[user.role as keyof typeof labels.papelUsuario]
    : 'Equipe'

  return (
    <div className="page-grid">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">Segurança da conta</Badge>
              <Badge variant="secondary">{roleLabel}</Badge>
            </div>
            <CardTitle className="pt-2 flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-primary" />
              Dados do usuário conectado
            </CardTitle>
            <CardDescription>
              Informações da sessão atual utilizada para acesso ao painel administrativo.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-2xl border border-border/60 bg-surface/60 p-4 space-y-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Nome
                </p>
                <p className="mt-1 text-sm font-semibold text-foreground">
                  {user?.name ?? 'Não informado'}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  E-mail de acesso
                </p>
                <p className="mt-1 text-sm font-semibold text-foreground">{user?.email}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Perfil
                </p>
                <p className="mt-1 text-sm font-semibold text-foreground">{roleLabel}</p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl border border-border/60 bg-primary/5 p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <p className="text-sm leading-6 text-muted-foreground">
                Ao salvar uma nova senha, sua sessão atual permanece ativa neste navegador e todas as
                demais sessões conectadas em outros dispositivos são desconectadas automaticamente.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-primary" />
              Alterar senha
            </CardTitle>
            <CardDescription>
              Informe sua senha atual e escolha uma nova senha com pelo menos 8 caracteres.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-4"
              onSubmit={handleSubmit((values) => {
                setFeedback(null)
                mutation.mutate(values)
              })}
            >
              {feedback && (
                <div
                  className={`rounded-[1.25rem] border px-4 py-3 text-sm ${
                    feedback.type === 'success'
                      ? 'border-success/20 bg-success/10 text-success'
                      : 'border-destructive/20 bg-destructive/10 text-destructive'
                  }`}
                >
                  {feedback.message}
                </div>
              )}

              <PasswordField
                id="currentPassword"
                label="Senha atual"
                autoComplete="current-password"
                placeholder="Digite sua senha atual"
                error={errors.currentPassword?.message}
                registration={register('currentPassword')}
              />

              <PasswordField
                id="newPassword"
                label="Nova senha"
                autoComplete="new-password"
                placeholder="Mínimo de 8 caracteres"
                error={errors.newPassword?.message}
                registration={register('newPassword')}
              />

              <PasswordField
                id="confirmNewPassword"
                label="Confirmar nova senha"
                autoComplete="new-password"
                placeholder="Repita a nova senha"
                error={errors.confirmNewPassword?.message}
                registration={register('confirmNewPassword')}
              />

              <div className="flex flex-wrap justify-end gap-3 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!isDirty || mutation.isPending}
                  onClick={() => {
                    setFeedback(null)
                    reset()
                  }}
                >
                  Limpar
                </Button>
                <Button type="submit" loading={mutation.isPending}>
                  Salvar nova senha
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
