import EmailAuthPage from '../account/EmailAuthPage';

export default function LoginPage({ searchParams }: PageProps<'/login'>) {
  return <EmailAuthPage mode="login" searchParams={searchParams} />;
}
