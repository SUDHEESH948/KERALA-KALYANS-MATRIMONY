import { useNavigate } from 'react-router-dom'
import ChangePasswordModal from '../components/ChangePasswordModal'
import { clearMemberSession } from '../utils/auth'

export default function ChangePasswordPage({ onPasswordChanged }) {
  const navigate = useNavigate()
  const currentMember = (() => {
    try {
      return JSON.parse(localStorage.getItem('apremiya_member_user') || 'null')
    } catch {
      return null
    }
  })()

  const token = localStorage.getItem('apremiya_member_token')

  const handleClose = () => {
    clearMemberSession()
    navigate('/', { replace: true })
  }

  return (
    <div className="min-h-screen bg-[#FAF7F1] flex items-center justify-center p-4">
      <ChangePasswordModal
        isOpen={true}
        userEmail={currentMember?.email}
        token={token}
        onClose={handleClose}
        onPasswordChanged={(member, fullToken) => {
          if (onPasswordChanged) {
            onPasswordChanged(member, fullToken)
          } else {
            navigate('/matches', { replace: true })
          }
        }}
        isMandatory={true}
      />
    </div>
  )
}
